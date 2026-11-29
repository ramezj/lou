package acp

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/jsonrpc"
)

// translator turns ACP session updates and requests into canonical
// events. Like the other adapters' translators it is a pure state machine
// with no I/O; the session serializes access.
//
// How ACP maps onto lou's model:
//   - agent_message_chunk and agent_thought_chunk stream message and
//     reasoning text. ACP has no "item finished" for text, so a text item
//     stays open until something else (another kind of chunk, a tool call,
//     the end of the turn) comes along;
//   - tool_call opens a tool item and tool_call_update merges into it,
//     completing it on status completed or failed;
//   - session/request_permission is an approval prompt;
//   - the session/prompt response ends the turn.
type translator struct {
	newID func() string
	now   func() time.Time

	name string // the agent's name, for messages

	inTurn       bool
	turnID       string
	turnStart    time.Time
	interrupting bool

	// text is the open message or reasoning item, if any.
	text *agent.Item
	// tools holds open tool items by toolCallId.
	tools  map[string]*agent.Item
	denied map[string]bool // toolCallId → the user denied it

	approvals map[string]*pendingApproval // lou approval id → request
}

type pendingApproval struct {
	rpcID   json.RawMessage
	itemID  string
	options map[agent.DecisionKind]string // decision → optionId
}

type reply struct {
	id     json.RawMessage
	result any
	err    *jsonrpc.Error
}

type out struct {
	events  []agent.Event
	replies []reply
}

func newTranslator(name string) *translator {
	return &translator{
		newID:     uuid.NewString,
		now:       time.Now,
		name:      name,
		tools:     map[string]*agent.Item{},
		denied:    map[string]bool{},
		approvals: map[string]*pendingApproval{},
	}
}

func (t *translator) emit(o *out, e agent.Event) {
	if t.inTurn {
		e.TurnID = t.turnID
	}
	o.events = append(o.events, e)
}

func snapshot(it *agent.Item) *agent.Item {
	c := *it
	if it.Tool != nil {
		tc := *it.Tool
		c.Tool = &tc
	}
	return &c
}

// Started reports the live ACP session.
func (t *translator) Started(sessionID, cwd, mode string) out {
	var o out
	t.emit(&o, agent.Event{Kind: agent.EventSessionStarted, Session: &agent.SessionInfo{
		ProviderSessionID: sessionID, Cwd: cwd, PermissionMode: mode,
	}})
	return o
}

// BeginTurn is called when the user sends a message.
func (t *translator) BeginTurn() out {
	var o out
	t.inTurn, t.turnID, t.turnStart, t.interrupting = true, t.newID(), t.now(), false
	t.emit(&o, agent.Event{Kind: agent.EventTurnStarted})
	return o
}

// Interrupt marks the turn as interrupting. ACP requires the client to
// answer every open permission request with "cancelled", so those replies
// come back too.
func (t *translator) Interrupt() out {
	var o out
	t.interrupting = true
	for id, a := range t.approvals {
		delete(t.approvals, id)
		o.replies = append(o.replies, reply{id: a.rpcID, result: permissionResult{Outcome: permissionOutcome{Outcome: "cancelled"}}})
		t.emit(&o, agent.Event{Kind: agent.EventApprovalResolved, ItemID: a.itemID, Resolution: &agent.ApprovalResolution{
			ApprovalID: id, Decision: agent.Decision{Kind: agent.DecisionDeny, Message: "Cancelled"},
		}})
	}
	return o
}

// Notify processes one notification. Only session/update matters.
func (t *translator) Notify(method string, params json.RawMessage) out {
	var o out
	if method != "session/update" || !t.inTurn {
		return o
	}
	var n updateNotification
	if json.Unmarshal(params, &n) != nil {
		return o
	}
	u := n.Update
	switch u.SessionUpdate {
	case "agent_message_chunk":
		t.chunk(&o, agent.ItemMessage, u)
	case "agent_thought_chunk":
		t.chunk(&o, agent.ItemReasoning, u)
	case "tool_call":
		t.closeText(&o)
		it := &agent.Item{ID: u.ToolCallID, Kind: agent.ItemToolCall, Status: agent.StatusInProgress, Tool: &agent.ToolCall{Kind: agent.ToolOther}}
		if it.ID == "" {
			it.ID = t.newID()
		}
		merge(it.Tool, u.toolFields, u.Content)
		t.tools[it.ID] = it
		t.emit(&o, agent.Event{Kind: agent.EventItemStarted, ItemID: it.ID, Item: snapshot(it)})
		t.settle(&o, it, u.Status)
	case "tool_call_update":
		it := t.tools[u.ToolCallID]
		if it == nil {
			return o
		}
		merge(it.Tool, u.toolFields, u.Content)
		t.settle(&o, it, u.Status)
	}
	return o
}

// chunk appends streamed text, opening a new item when the kind changes
// or the agent starts a new message.
func (t *translator) chunk(o *out, kind agent.ItemKind, u update) {
	var c contentBlock
	if json.Unmarshal(u.Content, &c) != nil || c.Type != "text" || c.Text == "" {
		return
	}
	if t.text != nil && (t.text.Kind != kind || (u.MessageID != "" && u.MessageID != t.text.ID)) {
		t.closeText(o)
	}
	if t.text == nil {
		id := u.MessageID
		if id == "" {
			id = t.newID()
		}
		t.text = &agent.Item{ID: id, Kind: kind, Status: agent.StatusInProgress}
		if kind == agent.ItemMessage {
			t.text.Role = agent.RoleAssistant
		}
		t.emit(o, agent.Event{Kind: agent.EventItemStarted, ItemID: id, Item: snapshot(t.text)})
	}
	t.text.Text += c.Text
	t.emit(o, agent.Event{Kind: agent.EventItemDelta, ItemID: t.text.ID, Delta: &agent.Delta{Field: agent.DeltaText, Text: c.Text}})
}

func (t *translator) closeText(o *out) {
	if t.text == nil {
		return
	}
	t.text.Status = agent.StatusCompleted
	t.emit(o, agent.Event{Kind: agent.EventItemCompleted, ItemID: t.text.ID, Item: snapshot(t.text)})
	t.text = nil
}

// settle completes a tool item when its status says it's done.
func (t *translator) settle(o *out, it *agent.Item, status *string) {
	if status == nil {
		return
	}
	switch *status {
	case "completed":
		it.Status = agent.StatusCompleted
	case "failed":
		it.Status = agent.StatusFailed
		if t.denied[it.ID] {
			it.Status = agent.StatusDeclined
		}
	default:
		return
	}
	delete(t.tools, it.ID)
	delete(t.denied, it.ID)
	t.emit(o, agent.Event{Kind: agent.EventItemCompleted, ItemID: it.ID, Item: snapshot(it)})
}

// Request processes one request from the agent. Permission prompts wait
// for the user; anything else (lou advertised no file or terminal
// capabilities) is refused so the agent never waits on lou forever.
func (t *translator) Request(id json.RawMessage, method string, params json.RawMessage) out {
	var o out
	if method != "session/request_permission" {
		o.replies = append(o.replies, reply{id: id, err: &jsonrpc.Error{
			Code: jsonrpc.CodeMethodNotFound, Message: fmt.Sprintf("lou does not support %q", method),
		}})
		return o
	}
	var p permissionParams
	_ = json.Unmarshal(params, &p)

	// Show the tool as the agent describes it now, on top of what we know.
	tool := agent.ToolCall{Kind: agent.ToolOther}
	if it := t.tools[p.ToolCall.ToolCallID]; it != nil {
		tool = *it.Tool
	}
	merge(&tool, p.ToolCall.toolFields, p.ToolCall.Content)
	if tool.Title == "" {
		tool.Title = "Use a tool"
	}

	a := &pendingApproval{rpcID: id, itemID: p.ToolCall.ToolCallID, options: map[agent.DecisionKind]string{}}
	var options []agent.ApprovalOption
	add := func(d agent.DecisionKind, opt permissionOption) {
		if _, ok := a.options[d]; ok {
			return
		}
		a.options[d] = opt.OptionID
		options = append(options, agent.ApprovalOption{Decision: d, Label: opt.Name})
	}
	// Order the choices lou's way (allow, allow always, deny) whatever
	// order the agent sent them in; prefer a one-time rejection for deny.
	for _, kind := range []string{"allow_once", "allow_always", "reject_once", "reject_always"} {
		for _, opt := range p.Options {
			if opt.Kind != kind {
				continue
			}
			switch kind {
			case "allow_once":
				add(agent.DecisionAllow, opt)
			case "allow_always":
				add(agent.DecisionAllowSession, opt)
			default:
				add(agent.DecisionDeny, opt)
			}
		}
	}
	if len(options) == 0 {
		o.replies = append(o.replies, reply{id: id, result: permissionResult{Outcome: permissionOutcome{Outcome: "cancelled"}}})
		return o
	}
	approvalID := t.newID()
	t.approvals[approvalID] = a
	t.emit(&o, agent.Event{Kind: agent.EventApprovalRequested, ItemID: a.itemID, Approval: &agent.ApprovalRequest{
		ID: approvalID, ItemID: a.itemID, Tool: tool, Options: options,
	}})
	return o
}

// Approve answers a pending permission request.
func (t *translator) Approve(approvalID string, d agent.Decision) (out, error) {
	var o out
	a, ok := t.approvals[approvalID]
	if !ok {
		return o, fmt.Errorf("no pending approval %q", approvalID)
	}
	optionID, ok := a.options[d.Kind]
	if !ok {
		return o, fmt.Errorf("the agent didn't offer %q", d.Kind)
	}
	delete(t.approvals, approvalID)
	if d.Kind == agent.DecisionDeny && a.itemID != "" {
		t.denied[a.itemID] = true
	}
	o.replies = append(o.replies, reply{id: a.rpcID, result: permissionResult{Outcome: permissionOutcome{Outcome: "selected", OptionID: optionID}}})
	t.emit(&o, agent.Event{Kind: agent.EventApprovalResolved, ItemID: a.itemID, Resolution: &agent.ApprovalResolution{
		ApprovalID: approvalID, Decision: d,
	}})
	return o, nil
}

// Finished ends the turn when session/prompt returns.
func (t *translator) Finished(stopReason string, err error) out {
	var o out
	if !t.inTurn {
		return o
	}
	res := &agent.TurnResult{Status: agent.TurnCompleted}
	switch {
	case err != nil:
		res.Status, res.Error = agent.TurnFailed, err.Error()
	case stopReason == "cancelled" || t.interrupting:
		res.Status = agent.TurnInterrupted
	case stopReason == "refusal":
		res.Status, res.Error = agent.TurnFailed, t.name+" declined to continue."
	case stopReason == "max_tokens":
		res.Status, res.Error = agent.TurnFailed, t.name+" hit its output limit."
	case stopReason == "max_turn_requests":
		res.Status, res.Error = agent.TurnFailed, t.name+" hit its limit of steps for one turn."
	}
	res.DurationMs = t.now().Sub(t.turnStart).Milliseconds()
	t.endTurn(&o, res)
	return o
}

// Exited is called when the agent process ends unexpectedly.
func (t *translator) Exited(reason string) out {
	var o out
	msg := t.name + " exited unexpectedly."
	if reason != "" {
		msg += " " + reason
	}
	t.emit(&o, agent.Event{Kind: agent.EventError, Error: &agent.ErrorInfo{Message: msg, Fatal: true}})
	if t.inTurn {
		t.endTurn(&o, &agent.TurnResult{Status: agent.TurnFailed, Error: msg})
	}
	return o
}

func (t *translator) endTurn(o *out, res *agent.TurnResult) {
	t.closeText(o)
	for id, it := range t.tools {
		it.Status = agent.StatusFailed
		if res.Status == agent.TurnInterrupted {
			it.Status = agent.StatusDeclined
		}
		t.emit(o, agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: snapshot(it)})
	}
	t.emit(o, agent.Event{Kind: agent.EventTurnCompleted, Turn: res})
	t.tools, t.denied, t.approvals = map[string]*agent.Item{}, map[string]bool{}, map[string]*pendingApproval{}
	t.inTurn, t.interrupting, t.turnStart = false, false, time.Time{}
}

// merge folds an ACP tool call (or update) into a canonical ToolCall.
func merge(tc *agent.ToolCall, f toolFields, content json.RawMessage) {
	if f.Kind != nil {
		tc.Kind, tc.Name = toolKind(*f.Kind), *f.Kind
	}
	if f.Title != nil {
		tc.Title = *f.Title
	}
	if in := object(f.RawInput); in != nil {
		tc.Input = in
		if c, ok := in["command"].(string); ok && tc.Kind == agent.ToolCommand {
			tc.Command = c
		}
	}
	if len(f.Locations) > 0 {
		tc.Paths = tc.Paths[:0]
		for _, l := range f.Locations {
			tc.Paths = append(tc.Paths, l.Path)
		}
	}
	var items []toolContent
	if json.Unmarshal(content, &items) == nil && len(items) > 0 {
		var text []string
		var changes []agent.FileChange
		for _, c := range items {
			switch c.Type {
			case "content":
				if c.Content != nil && c.Content.Type == "text" {
					text = append(text, c.Content.Text)
				}
			case "diff":
				fc := agent.FileChange{Path: c.Path, Kind: agent.FileAdd, NewText: c.NewText}
				if c.OldText != nil {
					fc.Kind, fc.OldText = agent.FileUpdate, *c.OldText
				}
				changes = append(changes, fc)
			}
		}
		if len(text) > 0 {
			tc.Output = agent.CapOutput(strings.Join(text, "\n"))
		}
		if len(changes) > 0 {
			tc.Changes = changes
			if len(tc.Paths) == 0 {
				for _, c := range changes {
					tc.Paths = append(tc.Paths, c.Path)
				}
			}
		}
	}
	if tc.Output == "" {
		var s string
		if json.Unmarshal(f.RawOutput, &s) == nil {
			tc.Output = agent.CapOutput(s)
		}
	}
	if tc.Title == "" && len(tc.Paths) > 0 {
		tc.Title = agent.BaseName(tc.Paths[0])
	}
}

func toolKind(k string) agent.ToolKind {
	switch k {
	case "read":
		return agent.ToolRead
	case "edit", "delete", "move":
		return agent.ToolFileChange
	case "search":
		return agent.ToolSearch
	case "execute":
		return agent.ToolCommand
	case "fetch":
		return agent.ToolWeb
	}
	return agent.ToolOther
}

func object(raw json.RawMessage) map[string]any {
	var m map[string]any
	if json.Unmarshal(raw, &m) != nil {
		return nil
	}
	return m
}
