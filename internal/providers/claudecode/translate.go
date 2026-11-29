package claudecode

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/ramezj/lou/internal/agent"
)

// translator turns Claude Code's stream-json output into canonical events.
//
// It is a pure state machine with no I/O: lines go in, events and stdin
// replies come out. That keeps the protocol logic testable against recorded
// transcripts. It is not safe for concurrent use; the session serializes
// access.
//
// How Claude's stream maps onto lou's model:
//   - stream_event content_block_start/delta give live text and thinking;
//   - each "assistant" message carries one finished content block (text,
//     thinking or tool_use), which completes the live item or creates it if
//     partial messages are off;
//   - "user" messages carry tool results;
//   - control_request can_use_tool is an approval prompt;
//   - "result" ends the turn with usage and cost.
type translator struct {
	newID func() string
	now   func() time.Time

	sessionID string

	inTurn       bool
	turnID       string
	turnStart    time.Time
	interrupting bool

	// open holds text/thinking items that started streaming but haven't
	// been completed by an "assistant" message yet, in stream order.
	open []string
	// byIndex maps a stream content-block index to its item, for deltas.
	byIndex map[int]string
	// items holds every in-progress item.
	items map[string]*agent.Item

	approvals map[string]*pendingApproval
	denied    map[string]bool // tool_use_id → the user denied it
}

type pendingApproval struct {
	requestID   string
	toolUseID   string
	input       map[string]any
	suggestions json.RawMessage
}

func newTranslator() *translator {
	return &translator{
		newID:     uuid.NewString,
		now:       time.Now,
		byIndex:   map[int]string{},
		items:     map[string]*agent.Item{},
		approvals: map[string]*pendingApproval{},
		denied:    map[string]bool{},
	}
}

// out collects what one step produces.
type out struct {
	events  []agent.Event
	replies [][]byte // lines to write to claude's stdin
}

func (t *translator) emit(o *out, e agent.Event) {
	if t.inTurn {
		e.TurnID = t.turnID
	}
	o.events = append(o.events, e)
}

// snapshot copies an item so later mutation can't change emitted events.
func snapshot(it *agent.Item) *agent.Item {
	c := *it
	if it.Tool != nil {
		tc := *it.Tool
		c.Tool = &tc
	}
	return &c
}

// BeginTurn is called when the user sends a message.
func (t *translator) BeginTurn() out {
	var o out
	t.inTurn, t.turnID, t.turnStart, t.interrupting = true, t.newID(), t.now(), false
	t.emit(&o, agent.Event{Kind: agent.EventTurnStarted})
	return o
}

// Interrupt returns the control request that interrupts the current turn.
func (t *translator) Interrupt() []byte {
	t.interrupting = true
	b, _ := json.Marshal(outControlRequest{
		Type: "control_request", RequestID: "lou-" + t.newID(),
		Request: map[string]string{"subtype": "interrupt"},
	})
	return b
}

// Line processes one line of claude's stdout.
func (t *translator) Line(line []byte) out {
	var o out
	var m message
	if err := json.Unmarshal(line, &m); err != nil {
		return o // not JSON (e.g. a stray log line): ignore
	}
	// Messages from subagents (the Task tool) carry a parent tool id. They
	// are skipped for now; the parent Task tool call still shows.
	if m.ParentToolUseID != nil && *m.ParentToolUseID != "" {
		return o
	}

	switch m.Type {
	case "system":
		if m.Subtype == "init" && m.SessionID != "" && m.SessionID != t.sessionID {
			t.sessionID = m.SessionID
			t.emit(&o, agent.Event{Kind: agent.EventSessionStarted, Session: &agent.SessionInfo{
				ProviderSessionID: m.SessionID, Model: m.Model, Cwd: m.Cwd, PermissionMode: m.PermissionMode,
			}})
		}
	case "stream_event":
		t.streamEvent(&o, m.Event)
	case "assistant":
		for _, b := range m.Message.blocks() {
			t.assistantBlock(&o, b)
		}
	case "user":
		for _, b := range m.Message.blocks() {
			if b.Type == "tool_result" {
				t.toolResult(&o, b)
			}
		}
	case "control_request":
		t.controlRequest(&o, m)
	case "result":
		t.result(&o, m)
	}
	return o
}

func (t *translator) streamEvent(o *out, ev *streamEvent) {
	if ev == nil {
		return
	}
	switch ev.Type {
	case "message_start":
		t.byIndex = map[int]string{}
	case "content_block_start":
		if ev.ContentBlock == nil {
			return
		}
		switch ev.ContentBlock.Type {
		case "text":
			t.startLive(o, ev.Index, agent.ItemMessage)
		case "thinking":
			t.startLive(o, ev.Index, agent.ItemReasoning)
		}
		// tool_use blocks are announced by the "assistant" message, once
		// their full input is known.
	case "content_block_delta":
		if ev.Delta == nil {
			return
		}
		id, ok := t.byIndex[ev.Index]
		if !ok {
			return
		}
		text := ev.Delta.Text
		if ev.Delta.Type == "thinking_delta" {
			text = ev.Delta.Thinking
		}
		if text == "" {
			return
		}
		if it := t.items[id]; it != nil {
			it.Text += text
		}
		t.emit(o, agent.Event{Kind: agent.EventItemDelta, ItemID: id, Delta: &agent.Delta{Field: agent.DeltaText, Text: text}})
	}
}

func (t *translator) startLive(o *out, index int, kind agent.ItemKind) {
	it := &agent.Item{ID: t.newID(), Kind: kind, Status: agent.StatusInProgress}
	if kind == agent.ItemMessage {
		it.Role = agent.RoleAssistant
	}
	t.items[it.ID] = it
	t.byIndex[index] = it.ID
	t.open = append(t.open, it.ID)
	t.emit(o, agent.Event{Kind: agent.EventItemStarted, ItemID: it.ID, Item: snapshot(it)})
}

// takeOpen removes and returns the oldest open item of the given kind.
func (t *translator) takeOpen(kind agent.ItemKind) *agent.Item {
	for i, id := range t.open {
		if it := t.items[id]; it != nil && it.Kind == kind {
			t.open = append(t.open[:i:i], t.open[i+1:]...)
			return it
		}
	}
	return nil
}

func (t *translator) assistantBlock(o *out, b contentBlock) {
	switch b.Type {
	case "text", "thinking":
		kind, text := agent.ItemMessage, b.Text
		if b.Type == "thinking" {
			kind, text = agent.ItemReasoning, b.Thinking
		}
		it := t.takeOpen(kind)
		if it == nil {
			// Partial messages are off, or the start was missed: the block
			// arrives complete.
			it = &agent.Item{ID: t.newID(), Kind: kind, Status: agent.StatusInProgress}
			if kind == agent.ItemMessage {
				it.Role = agent.RoleAssistant
			}
			t.emit(o, agent.Event{Kind: agent.EventItemStarted, ItemID: it.ID, Item: snapshot(it)})
		}
		it.Text, it.Status = text, agent.StatusCompleted
		delete(t.items, it.ID)
		t.emit(o, agent.Event{Kind: agent.EventItemCompleted, ItemID: it.ID, Item: snapshot(it)})

	case "tool_use":
		if b.ID == "" {
			return
		}
		tc := toolCall(b.Name, b.Input)
		it := &agent.Item{ID: b.ID, Kind: agent.ItemToolCall, Status: agent.StatusInProgress, Tool: &tc}
		t.items[it.ID] = it
		t.emit(o, agent.Event{Kind: agent.EventItemStarted, ItemID: it.ID, Item: snapshot(it)})
	}
}

func (t *translator) toolResult(o *out, b contentBlock) {
	it := t.items[b.ToolUseID]
	if it == nil {
		tc := agent.ToolCall{Kind: agent.ToolOther, Name: "tool"}
		it = &agent.Item{ID: b.ToolUseID, Kind: agent.ItemToolCall, Tool: &tc}
	}
	delete(t.items, b.ToolUseID)
	it.Tool.Output = agent.CapOutput(b.resultText())
	switch {
	case t.denied[b.ToolUseID]:
		it.Status = agent.StatusDeclined
		delete(t.denied, b.ToolUseID)
	case b.IsError:
		it.Status = agent.StatusFailed
	default:
		it.Status = agent.StatusCompleted
	}
	t.emit(o, agent.Event{Kind: agent.EventItemCompleted, ItemID: it.ID, Item: snapshot(it)})
}

func (t *translator) controlRequest(o *out, m message) {
	var req controlRequest
	_ = json.Unmarshal(m.Request, &req)
	if req.Subtype != "can_use_tool" {
		// Unknown requests (hooks, MCP messages, ...) get an error so
		// claude never waits on us forever.
		o.replies = append(o.replies, mustJSON(outControlResponse{Type: "control_response", Response: controlResponse{
			Subtype: "error", RequestID: m.RequestID, Error: fmt.Sprintf("lou does not support %q control requests", req.Subtype),
		}}))
		return
	}

	id := t.newID()
	t.approvals[id] = &pendingApproval{
		requestID: m.RequestID, toolUseID: req.ToolUseID, input: req.Input, suggestions: req.PermissionSuggestions,
	}
	options := []agent.ApprovalOption{{Decision: agent.DecisionAllow, Label: "Allow once"}}
	if hasSuggestions(req.PermissionSuggestions) {
		options = append(options, agent.ApprovalOption{Decision: agent.DecisionAllowSession, Label: "Allow for this session"})
	}
	options = append(options, agent.ApprovalOption{Decision: agent.DecisionDeny, Label: "Deny"})

	t.emit(o, agent.Event{Kind: agent.EventApprovalRequested, ItemID: req.ToolUseID, Approval: &agent.ApprovalRequest{
		ID: id, ItemID: req.ToolUseID, Tool: toolCall(req.ToolName, req.Input), Reason: req.DecisionReason, Options: options,
	}})
}

func hasSuggestions(raw json.RawMessage) bool {
	s := strings.TrimSpace(string(raw))
	return s != "" && s != "null" && s != "[]"
}

// Approve answers a pending approval. It returns the reply for claude's
// stdin and the approval.resolved event.
func (t *translator) Approve(approvalID string, d agent.Decision) (out, error) {
	var o out
	a, ok := t.approvals[approvalID]
	if !ok {
		return o, fmt.Errorf("no pending approval %q", approvalID)
	}
	delete(t.approvals, approvalID)

	var res permissionResult
	switch d.Kind {
	case agent.DecisionAllow, agent.DecisionAllowSession:
		res = permissionResult{Behavior: "allow", UpdatedInput: a.input}
		if res.UpdatedInput == nil {
			res.UpdatedInput = map[string]any{}
		}
		if d.Kind == agent.DecisionAllowSession && hasSuggestions(a.suggestions) {
			res.UpdatedPermissions = a.suggestions
		}
	case agent.DecisionDeny:
		msg := d.Message
		if msg == "" {
			msg = "The user denied this action."
		}
		res = permissionResult{Behavior: "deny", Message: msg}
		if a.toolUseID != "" {
			t.denied[a.toolUseID] = true
		}
	default:
		return o, fmt.Errorf("unknown decision %q", d.Kind)
	}
	o.replies = append(o.replies, mustJSON(outControlResponse{Type: "control_response", Response: controlResponse{
		Subtype: "success", RequestID: a.requestID, Response: res,
	}}))
	t.emit(&o, agent.Event{Kind: agent.EventApprovalResolved, ItemID: a.toolUseID, Resolution: &agent.ApprovalResolution{
		ApprovalID: approvalID, Decision: d,
	}})
	return o, nil
}

func (t *translator) result(o *out, m message) {
	if m.Usage != nil || m.TotalCostUSD != nil {
		u := &agent.Usage{CostUSD: m.TotalCostUSD}
		if m.Usage != nil {
			u.InputTokens = m.Usage.InputTokens
			u.OutputTokens = m.Usage.OutputTokens
			u.CacheReadTokens = m.Usage.CacheReadInputTokens
			u.CacheWriteTokens = m.Usage.CacheCreationInputTokens
		}
		t.emit(o, agent.Event{Kind: agent.EventUsage, Usage: u})
	}

	res := &agent.TurnResult{Status: agent.TurnCompleted, DurationMs: m.DurationMs}
	switch {
	case t.interrupting:
		res.Status = agent.TurnInterrupted
	case m.Subtype != "success" || m.IsError:
		res.Status = agent.TurnFailed
		res.Error = m.Result
		if len(m.Errors) > 0 {
			res.Error = strings.Join(m.Errors, "; ")
		}
		if res.Error == "" {
			res.Error = "Claude Code reported an error (" + m.Subtype + ")."
		}
	}
	if res.DurationMs == 0 && !t.turnStart.IsZero() {
		res.DurationMs = t.now().Sub(t.turnStart).Milliseconds()
	}
	t.endTurn(o, res)
}

// endTurn settles anything still open and emits turn.completed.
func (t *translator) endTurn(o *out, res *agent.TurnResult) {
	for id, it := range t.items {
		it.Status = agent.StatusFailed
		t.emit(o, agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: snapshot(it)})
	}
	t.emit(o, agent.Event{Kind: agent.EventTurnCompleted, Turn: res})
	t.items, t.open, t.byIndex = map[string]*agent.Item{}, nil, map[int]string{}
	t.approvals, t.denied = map[string]*pendingApproval{}, map[string]bool{}
	t.inTurn, t.interrupting, t.turnStart = false, false, time.Time{}
}

// Exited is called when the claude process ends unexpectedly.
func (t *translator) Exited(reason string) out {
	var o out
	msg := "Claude Code exited unexpectedly."
	if reason != "" {
		msg += " " + reason
	}
	t.emit(&o, agent.Event{Kind: agent.EventError, Error: &agent.ErrorInfo{Message: msg, Fatal: true}})
	if t.inTurn {
		t.endTurn(&o, &agent.TurnResult{Status: agent.TurnFailed, Error: msg})
	}
	return o
}

func mustJSON(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err) // only called with types we control
	}
	return b
}
