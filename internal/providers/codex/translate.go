package codex

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/jsonrpc"
)

// translator turns Codex app-server notifications and requests into
// canonical events.
//
// Like the Claude Code translator it is a pure state machine with no I/O,
// so it can be tested against recorded transcripts. It is not safe for
// concurrent use; the session serializes access.
//
// How Codex maps onto lou's model:
//   - item/started and item/completed bracket every item; agentMessage and
//     reasoning become message and reasoning items, commandExecution,
//     fileChange, mcpToolCall, dynamicToolCall and webSearch become tool
//     calls; userMessage is skipped (lou records the user's message itself);
//   - item/*/delta notifications stream text and tool output;
//   - item/commandExecution/requestApproval and item/fileChange/requestApproval
//     are approval prompts, answered with a JSON-RPC reply;
//   - thread/tokenUsage/updated reports usage per model request;
//   - turn/completed ends the turn.
type translator struct {
	newID func() string
	now   func() time.Time

	inTurn       bool
	turnID       string // lou's id for the turn
	codexTurn    string // Codex's id, needed to interrupt
	turnStart    time.Time
	interrupting bool

	// items holds every in-progress item by Codex item id.
	items map[string]*agent.Item
	// quiet holds reasoning items that haven't produced text yet. Codex
	// often opens reasoning that stays empty, so a reasoning item is only
	// shown once it has something to say.
	quiet map[string]*agent.Item
	// reasoningSource records which stream (summary or raw text) feeds a
	// reasoning item, so the two are never mixed.
	reasoningSource map[string]string

	approvals map[string]*pendingApproval // lou approval id → request
}

type pendingApproval struct {
	rpcID  json.RawMessage
	itemID string
}

// reply is a JSON-RPC answer to one of Codex's requests.
type reply struct {
	id     json.RawMessage
	result any
	err    *jsonrpc.Error
}

// out collects what one step produces.
type out struct {
	events  []agent.Event
	replies []reply
}

func newTranslator() *translator {
	return &translator{
		newID:           uuid.NewString,
		now:             time.Now,
		items:           map[string]*agent.Item{},
		quiet:           map[string]*agent.Item{},
		reasoningSource: map[string]string{},
		approvals:       map[string]*pendingApproval{},
	}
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

// Started reports the live Codex thread.
func (t *translator) Started(threadID, model, cwd, mode string) out {
	var o out
	t.emit(&o, agent.Event{Kind: agent.EventSessionStarted, Session: &agent.SessionInfo{
		ProviderSessionID: threadID, Model: model, Cwd: cwd, PermissionMode: mode,
	}})
	return o
}

// BeginTurn is called when the user sends a message.
func (t *translator) BeginTurn() out {
	var o out
	t.inTurn, t.turnID, t.codexTurn, t.turnStart, t.interrupting = true, t.newID(), "", t.now(), false
	t.emit(&o, agent.Event{Kind: agent.EventTurnStarted})
	return o
}

// TurnAccepted records Codex's id for the running turn.
func (t *translator) TurnAccepted(codexTurn string) {
	if t.inTurn && codexTurn != "" {
		t.codexTurn = codexTurn
	}
}

// Interrupt marks the turn as interrupting and returns Codex's turn id
// (empty if Codex hasn't told us yet).
func (t *translator) Interrupt() string {
	t.interrupting = true
	return t.codexTurn
}

// Notify processes one notification.
func (t *translator) Notify(method string, params json.RawMessage) out {
	var o out
	switch method {
	case "turn/started":
		var n turnNotification
		if json.Unmarshal(params, &n) == nil {
			t.TurnAccepted(n.Turn.ID)
		}
	case "item/started":
		var n itemNotification
		if json.Unmarshal(params, &n) == nil {
			t.itemStarted(&o, n.Item)
		}
	case "item/completed":
		var n itemNotification
		if json.Unmarshal(params, &n) == nil {
			t.itemCompleted(&o, n.Item)
		}
	case "item/agentMessage/delta":
		t.textDelta(&o, params, "")
	case "item/reasoning/summaryTextDelta":
		t.textDelta(&o, params, "summary")
	case "item/reasoning/textDelta":
		t.textDelta(&o, params, "text")
	case "item/reasoning/summaryPartAdded":
		var d deltaNotification
		if json.Unmarshal(params, &d) == nil {
			if it := t.items[d.ItemID]; it != nil && it.Text != "" && t.reasoningSource[d.ItemID] == "summary" {
				t.appendText(&o, it, "\n\n")
			}
		}
	case "item/commandExecution/outputDelta", "item/fileChange/outputDelta":
		var d deltaNotification
		if json.Unmarshal(params, &d) == nil {
			if it := t.items[d.ItemID]; it != nil && it.Tool != nil && d.Delta != "" {
				it.Tool.Output = agent.CapOutput(it.Tool.Output + d.Delta)
				t.emit(&o, agent.Event{Kind: agent.EventItemDelta, ItemID: it.ID, Delta: &agent.Delta{Field: agent.DeltaOutput, Text: d.Delta}})
			}
		}
	case "thread/tokenUsage/updated":
		// Codex sometimes repeats the last update after turn/completed.
		// Usage belongs to a turn, so late updates are dropped.
		var n tokenUsageNotification
		if t.inTurn && json.Unmarshal(params, &n) == nil {
			l := n.TokenUsage.Last
			// Codex counts cached tokens inside inputTokens; lou (like
			// Claude) keeps them apart. Usage events are summed, and "last"
			// is one model request, so the sum is the turn's total.
			t.emit(&o, agent.Event{Kind: agent.EventUsage, Usage: &agent.Usage{
				InputTokens:      max(l.InputTokens-l.CachedInputTokens, 0),
				OutputTokens:     l.OutputTokens,
				CacheReadTokens:  l.CachedInputTokens,
				CacheWriteTokens: l.CacheWriteInputTokens,
			}})
		}
	case "turn/completed":
		var n turnNotification
		if json.Unmarshal(params, &n) == nil && t.inTurn {
			t.turnCompleted(&o, n.Turn)
		}
	case "serverRequest/resolved":
		// Codex settled a request without us (e.g. the turn was
		// interrupted while an approval was open). Close the prompt.
		var n struct {
			RequestID json.RawMessage `json:"requestId"`
		}
		if json.Unmarshal(params, &n) == nil {
			for id, a := range t.approvals {
				if string(a.rpcID) == string(n.RequestID) {
					delete(t.approvals, id)
					t.emit(&o, agent.Event{Kind: agent.EventApprovalResolved, ItemID: a.itemID, Resolution: &agent.ApprovalResolution{
						ApprovalID: id, Decision: agent.Decision{Kind: agent.DecisionDeny, Message: "Cancelled"},
					}})
				}
			}
		}
	}
	return o
}

// Request processes one request from Codex. Approval prompts wait for the
// user; anything else is refused so Codex never waits on lou forever.
func (t *translator) Request(id json.RawMessage, method string, params json.RawMessage) out {
	var o out
	switch method {
	case "item/commandExecution/requestApproval", "item/fileChange/requestApproval":
		var p approvalParams
		_ = json.Unmarshal(params, &p)
		var tool agent.ToolCall
		if it := t.items[p.ItemID]; it != nil && it.Tool != nil {
			tool = *it.Tool
		} else if p.Command != nil {
			tool = agent.ToolCall{Kind: agent.ToolCommand, Name: "shell", Command: *p.Command, Title: agent.FirstLine(*p.Command)}
		} else {
			tool = agent.ToolCall{Kind: agent.ToolFileChange, Name: "apply_patch", Title: "Edit files"}
		}
		approvalID := t.newID()
		t.approvals[approvalID] = &pendingApproval{rpcID: id, itemID: p.ItemID}
		reason := ""
		if p.Reason != nil {
			reason = *p.Reason
		}
		t.emit(&o, agent.Event{Kind: agent.EventApprovalRequested, ItemID: p.ItemID, Approval: &agent.ApprovalRequest{
			ID: approvalID, ItemID: p.ItemID, Tool: tool, Reason: reason,
			Options: []agent.ApprovalOption{
				{Decision: agent.DecisionAllow, Label: "Allow once"},
				{Decision: agent.DecisionAllowSession, Label: "Allow for this session"},
				{Decision: agent.DecisionDeny, Label: "Deny"},
			},
		}})
	default:
		o.replies = append(o.replies, reply{id: id, err: &jsonrpc.Error{
			Code: jsonrpc.CodeMethodNotFound, Message: fmt.Sprintf("lou does not support %q requests", method),
		}})
	}
	return o
}

// Approve answers a pending approval.
func (t *translator) Approve(approvalID string, d agent.Decision) (out, error) {
	var o out
	a, ok := t.approvals[approvalID]
	if !ok {
		return o, fmt.Errorf("no pending approval %q", approvalID)
	}
	var decision string
	switch d.Kind {
	case agent.DecisionAllow:
		decision = "accept"
	case agent.DecisionAllowSession:
		decision = "acceptForSession"
	case agent.DecisionDeny:
		decision = "decline"
	default:
		return o, fmt.Errorf("unknown decision %q", d.Kind)
	}
	delete(t.approvals, approvalID)
	o.replies = append(o.replies, reply{id: a.rpcID, result: approvalResponse{Decision: decision}})
	t.emit(&o, agent.Event{Kind: agent.EventApprovalResolved, ItemID: a.itemID, Resolution: &agent.ApprovalResolution{
		ApprovalID: approvalID, Decision: d,
	}})
	return o, nil
}

// Exited is called when the Codex process ends unexpectedly.
func (t *translator) Exited(reason string) out {
	var o out
	msg := "Codex exited unexpectedly."
	if reason != "" {
		msg += " " + reason
	}
	t.emit(&o, agent.Event{Kind: agent.EventError, Error: &agent.ErrorInfo{Message: msg, Fatal: true}})
	if t.inTurn {
		t.endTurn(&o, &agent.TurnResult{Status: agent.TurnFailed, Error: msg})
	}
	return o
}

func (t *translator) itemStarted(o *out, ci item) {
	it := t.convert(ci)
	if it == nil {
		return
	}
	it.Status = agent.StatusInProgress
	if it.Kind == agent.ItemReasoning && it.Text == "" {
		t.quiet[it.ID] = it
		return
	}
	t.items[it.ID] = it
	t.emit(o, agent.Event{Kind: agent.EventItemStarted, ItemID: it.ID, Item: snapshot(it)})
}

// wake shows a quiet reasoning item now that it has text.
func (t *translator) wake(o *out, id string) *agent.Item {
	it := t.quiet[id]
	if it == nil {
		return nil
	}
	delete(t.quiet, id)
	t.items[id] = it
	t.emit(o, agent.Event{Kind: agent.EventItemStarted, ItemID: id, Item: snapshot(it)})
	return it
}

func (t *translator) itemCompleted(o *out, ci item) {
	it := t.convert(ci)
	if it == nil {
		return
	}
	if _, ok := t.quiet[it.ID]; ok {
		delete(t.quiet, it.ID)
		if it.Text == "" {
			return // reasoning that never said anything
		}
		t.emit(o, agent.Event{Kind: agent.EventItemStarted, ItemID: it.ID, Item: snapshot(&agent.Item{ID: it.ID, Kind: it.Kind, Status: agent.StatusInProgress})})
	}
	prev := t.items[it.ID]
	delete(t.items, it.ID)
	delete(t.reasoningSource, it.ID)
	// Keep streamed text or output if the final item came without it.
	if prev != nil {
		if it.Text == "" {
			it.Text = prev.Text
		}
		if it.Tool != nil && prev.Tool != nil && it.Tool.Output == "" {
			it.Tool.Output = prev.Tool.Output
		}
	}
	t.emit(o, agent.Event{Kind: agent.EventItemCompleted, ItemID: it.ID, Item: snapshot(it)})
}

func (t *translator) textDelta(o *out, params json.RawMessage, source string) {
	var d deltaNotification
	if json.Unmarshal(params, &d) != nil || d.Delta == "" {
		return
	}
	it := t.items[d.ItemID]
	if it == nil {
		it = t.wake(o, d.ItemID)
	}
	if it == nil {
		return
	}
	if source != "" {
		if s, ok := t.reasoningSource[it.ID]; ok && s != source {
			return
		}
		t.reasoningSource[it.ID] = source
	}
	t.appendText(o, it, d.Delta)
}

func (t *translator) appendText(o *out, it *agent.Item, s string) {
	it.Text += s
	t.emit(o, agent.Event{Kind: agent.EventItemDelta, ItemID: it.ID, Delta: &agent.Delta{Field: agent.DeltaText, Text: s}})
}

func (t *translator) turnCompleted(o *out, ct turn) {
	res := &agent.TurnResult{Status: agent.TurnCompleted}
	switch {
	case ct.Status == "interrupted" || t.interrupting:
		res.Status = agent.TurnInterrupted
	case ct.Status == "failed":
		res.Status = agent.TurnFailed
		res.Error = "Codex reported an error."
		if ct.Error != nil && ct.Error.Message != "" {
			res.Error = ct.Error.Message
		}
	}
	if ct.DurationMs != nil {
		res.DurationMs = *ct.DurationMs
	} else if !t.turnStart.IsZero() {
		res.DurationMs = t.now().Sub(t.turnStart).Milliseconds()
	}
	t.endTurn(o, res)
}

// endTurn settles anything still open and emits turn.completed.
func (t *translator) endTurn(o *out, res *agent.TurnResult) {
	for id, it := range t.items {
		it.Status = agent.StatusFailed
		if res.Status == agent.TurnInterrupted {
			it.Status = agent.StatusDeclined
		}
		t.emit(o, agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: snapshot(it)})
	}
	t.emit(o, agent.Event{Kind: agent.EventTurnCompleted, Turn: res})
	t.items, t.quiet, t.reasoningSource = map[string]*agent.Item{}, map[string]*agent.Item{}, map[string]string{}
	t.approvals = map[string]*pendingApproval{}
	t.inTurn, t.interrupting, t.turnStart, t.codexTurn = false, false, time.Time{}, ""
}

// convert maps a Codex item onto a canonical item, or nil for items lou
// doesn't show.
func (t *translator) convert(ci item) *agent.Item {
	switch ci.Type {
	case "agentMessage":
		return &agent.Item{ID: ci.ID, Kind: agent.ItemMessage, Role: agent.RoleAssistant, Status: agent.StatusCompleted, Text: ci.Text}
	case "reasoning":
		text := strings.Join(ci.Summary, "\n\n")
		if text == "" {
			text = strings.Join(ci.Content, "\n\n")
		}
		return &agent.Item{ID: ci.ID, Kind: agent.ItemReasoning, Status: agent.StatusCompleted, Text: text}
	case "commandExecution", "fileChange", "mcpToolCall", "dynamicToolCall", "webSearch":
		tc := toolCall(ci)
		return &agent.Item{ID: ci.ID, Kind: agent.ItemToolCall, Status: itemStatus(ci), Tool: &tc}
	}
	return nil
}

func itemStatus(ci item) agent.ItemStatus {
	switch ci.Status {
	case "failed":
		return agent.StatusFailed
	case "declined":
		return agent.StatusDeclined
	case "inProgress":
		return agent.StatusInProgress
	}
	if ci.Error != nil {
		return agent.StatusFailed
	}
	return agent.StatusCompleted
}
