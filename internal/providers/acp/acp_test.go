package acp

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/agent/agenttest"
	"github.com/ramezj/lou/internal/jsonrpc"
)

// The test binary doubles as a fake ACP agent: when LOU_FAKE_ACP is set it
// serves a small scripted agent on stdio instead of running tests. That
// exercises process spawning, pipes, JSON-RPC both ways and shutdown
// without installing a real agent.
func TestMain(m *testing.M) {
	if os.Getenv("LOU_FAKE_ACP") != "" {
		fakeAgent()
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func fakeAgent() {
	var (
		conn      *jsonrpc.Conn
		mu        sync.Mutex
		mode      = "default"
		cancelled = make(chan struct{}, 1)
	)
	update := func(u map[string]any) {
		conn.Notify("session/update", map[string]any{"sessionId": "s", "update": u})
	}
	chunk := func(kind, text string) {
		update(map[string]any{"sessionUpdate": kind, "content": map[string]any{"type": "text", "text": text}})
	}
	prompt := func(id json.RawMessage, text string) {
		switch text {
		case "edit":
			chunk("agent_thought_chunk", "Thinking")
			chunk("agent_message_chunk", "I'll edit ")
			chunk("agent_message_chunk", "a.txt.")
			update(map[string]any{"sessionUpdate": "tool_call", "toolCallId": "t1", "title": "Edit a.txt", "kind": "edit", "status": "pending",
				"locations": []any{map[string]any{"path": "/w/a.txt"}},
				"content":   []any{map[string]any{"type": "diff", "path": "/w/a.txt", "oldText": "one\n", "newText": "two\n"}}})
			var res permissionResult
			err := conn.Call(context.Background(), "session/request_permission", map[string]any{
				"sessionId": "s", "toolCall": map[string]any{"toolCallId": "t1"},
				"options": []any{
					map[string]any{"optionId": "no", "name": "Reject", "kind": "reject_once"},
					map[string]any{"optionId": "yes", "name": "Allow", "kind": "allow_once"},
					map[string]any{"optionId": "always", "name": "Always allow", "kind": "allow_always"},
				}}, &res)
			status := "failed"
			if err == nil && res.Outcome.Outcome == "selected" && res.Outcome.OptionID != "no" {
				status = "completed"
			}
			update(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": status,
				"content": []any{
					map[string]any{"type": "diff", "path": "/w/a.txt", "oldText": "one\n", "newText": "two\n"},
					map[string]any{"type": "content", "content": map[string]any{"type": "text", "text": "chose " + res.Outcome.OptionID}},
				}})
			chunk("agent_message_chunk", "Done.")
		case "run":
			update(map[string]any{"sessionUpdate": "tool_call", "toolCallId": "t2", "title": "echo hi", "kind": "execute", "status": "in_progress",
				"rawInput": map[string]any{"command": "echo hi"}})
			update(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": "t2", "status": "completed", "rawOutput": "hi"})
		case "slow":
			for {
				select {
				case <-cancelled:
					conn.Reply(id, map[string]any{"stopReason": "cancelled"})
					return
				case <-time.After(20 * time.Millisecond):
					chunk("agent_message_chunk", "la ")
				}
			}
		case "mode?":
			mu.Lock()
			chunk("agent_message_chunk", "mode="+mode)
			mu.Unlock()
		case "fs":
			err := conn.Call(context.Background(), "fs/read_text_file", map[string]any{"sessionId": "s", "path": "/w/a.txt"}, nil)
			chunk("agent_message_chunk", "fs error: "+err.Error())
		case "refuse":
			conn.Reply(id, map[string]any{"stopReason": "refusal"})
			return
		case "crash":
			os.Exit(3)
		}
		conn.Reply(id, map[string]any{"stopReason": "end_turn"})
	}
	done := make(chan struct{})
	conn = jsonrpc.New(os.Stdout, "2.0", jsonrpc.Handler{
		Notify: func(method string, _ json.RawMessage) {
			if method == "session/cancel" {
				cancelled <- struct{}{}
			}
		},
		Request: func(id json.RawMessage, method string, params json.RawMessage) {
			switch method {
			case "initialize":
				conn.Reply(id, map[string]any{"protocolVersion": 1, "agentCapabilities": map[string]any{"loadSession": true}})
			case "session/new":
				conn.Reply(id, map[string]any{"sessionId": "sess-1", "modes": map[string]any{
					"currentModeId": "default",
					"availableModes": []any{
						map[string]any{"id": "default", "name": "Default", "description": "Asks first"},
						map[string]any{"id": "yolo", "name": "YOLO", "description": "Never asks"},
					}}})
			case "session/load":
				// History replay, which lou must not show as a new turn.
				chunk("user_message_chunk", "old question")
				chunk("agent_message_chunk", "old answer")
				conn.Reply(id, map[string]any{})
			case "session/set_mode":
				var p setModeParams
				json.Unmarshal(params, &p)
				mu.Lock()
				mode = p.ModeID
				mu.Unlock()
				conn.Reply(id, map[string]any{})
			case "session/prompt":
				var p promptParams
				json.Unmarshal(params, &p)
				go prompt(id, p.Prompt[0].Text)
			default:
				conn.ReplyError(id, jsonrpc.CodeMethodNotFound, "no "+method)
			}
		},
	})
	go func() { conn.Run(os.Stdin); close(done) }()
	<-done
}

func fake() *Provider {
	return New(Config{ID: "fake-acp", Name: "Fake", Command: "fake", Path: os.Args[0], Env: []string{"LOU_FAKE_ACP=1"}})
}

type harness struct {
	t    *testing.T
	sink *agenttest.Sink
	sess agent.Session
}

func start(t *testing.T, p *Provider, opts agent.SessionOptions) *harness {
	t.Helper()
	h := &harness{t: t, sink: agenttest.NewSink()}
	s, err := p.StartSession(context.Background(), opts, h.sink.Emit)
	if err != nil {
		t.Fatal(err)
	}
	h.sess = s
	t.Cleanup(func() { s.Close() })
	return h
}

// turn sends text, answers approvals with d, and returns the turn's events.
func (h *harness) turn(text string, d agent.DecisionKind) []agent.Event {
	h.t.Helper()
	from := h.sink.Mark()
	if err := h.sess.Send(context.Background(), agent.Input{Text: text}); err != nil {
		h.t.Fatal(err)
	}
	for i := from; ; i++ {
		e := h.sink.WaitFrom(h.t, i, 10*time.Second, func(e agent.Event) bool {
			return e.Kind == agent.EventApprovalRequested || e.Kind == agent.EventTurnCompleted
		})
		if e.Kind == agent.EventTurnCompleted {
			return h.sink.Events()[from:]
		}
		if err := h.sess.RespondApproval(context.Background(), e.Approval.ID, agent.Decision{Kind: d}); err != nil {
			h.t.Fatal(err)
		}
		for j, ev := range h.sink.Events() {
			if ev.Approval != nil && ev.Approval.ID == e.Approval.ID {
				i = j
			}
		}
	}
}

func last(evs []agent.Event) agent.TurnResult { return *evs[len(evs)-1].Turn }

func TestConversation(t *testing.T) {
	p := fake()
	if len(p.Capabilities().PermissionModes) != 0 {
		t.Fatal("modes are only known after a session")
	}
	h := start(t, p, agent.SessionOptions{Cwd: t.TempDir(), PermissionMode: "yolo"})

	started := h.sink.WaitFor(t, agenttest.Of(agent.EventSessionStarted)).Session
	if started.ProviderSessionID != "sess-1" || started.PermissionMode != "yolo" {
		t.Fatalf("session = %+v", started)
	}
	modes := p.Capabilities().PermissionModes
	if len(modes) != 2 || modes[1].ID != "yolo" || !modes[1].Danger || modes[0].Danger {
		t.Fatalf("modes = %+v", modes)
	}
	if evs := h.turn("mode?", agent.DecisionAllow); agenttest.CompletedItems(evs, agent.ItemMessage)[0].Text != "mode=yolo" {
		t.Fatal("set_mode wasn't applied")
	}

	// An approved edit, with thinking and text around it.
	evs := h.turn("edit", agent.DecisionAllow)
	if r := last(evs); r.Status != agent.TurnCompleted {
		t.Fatalf("turn = %+v", r)
	}
	if th := agenttest.CompletedItems(evs, agent.ItemReasoning); len(th) != 1 || th[0].Text != "Thinking" {
		t.Fatalf("reasoning = %+v", th)
	}
	msgs := agenttest.CompletedItems(evs, agent.ItemMessage)
	if len(msgs) != 2 || msgs[0].Text != "I'll edit a.txt." || msgs[1].Text != "Done." {
		t.Fatalf("messages = %+v", msgs)
	}
	var asked *agent.ApprovalRequest
	for _, e := range evs {
		if e.Kind == agent.EventApprovalRequested {
			asked = e.Approval
		}
	}
	if asked == nil || asked.Tool.Kind != agent.ToolFileChange || asked.Tool.Title != "Edit a.txt" || len(asked.Tool.Changes) != 1 {
		t.Fatalf("approval = %+v", asked)
	}
	if got := []agent.DecisionKind{asked.Options[0].Decision, asked.Options[1].Decision, asked.Options[2].Decision}; got[0] != agent.DecisionAllow || got[2] != agent.DecisionDeny {
		t.Fatalf("options should be allow, allow always, deny: %+v", asked.Options)
	}
	edit := agenttest.CompletedItems(evs, agent.ItemToolCall)[0]
	c := edit.Tool.Changes[0]
	if edit.Status != agent.StatusCompleted || edit.Tool.Output != "chose yes" || c.Kind != agent.FileUpdate || c.OldText != "one\n" || c.NewText != "two\n" {
		t.Fatalf("edit = %+v %+v", edit, edit.Tool)
	}

	// A command with raw input and output.
	evs = h.turn("run", agent.DecisionAllow)
	run := agenttest.CompletedItems(evs, agent.ItemToolCall)[0]
	if run.Tool.Kind != agent.ToolCommand || run.Tool.Command != "echo hi" || run.Tool.Output != "hi" {
		t.Fatalf("run = %+v", run.Tool)
	}

	// An interrupt ends the turn as interrupted and the session goes on.
	from := h.sink.Mark()
	if err := h.sess.Send(context.Background(), agent.Input{Text: "slow"}); err != nil {
		t.Fatal(err)
	}
	h.sink.WaitFrom(t, from, 10*time.Second, agenttest.Of(agent.EventItemDelta))
	if err := h.sess.Interrupt(context.Background()); err != nil {
		t.Fatal(err)
	}
	if r := *h.sink.WaitFrom(t, from, 10*time.Second, agenttest.Of(agent.EventTurnCompleted)).Turn; r.Status != agent.TurnInterrupted {
		t.Fatalf("slow turn = %+v", r)
	}
	if r := last(h.turn("run", agent.DecisionAllow)); r.Status != agent.TurnCompleted {
		t.Fatalf("after interrupt = %+v", r)
	}

	agenttest.CheckInvariants(t, h.sink.Events())
}

func TestDeniedEditIsDeclined(t *testing.T) {
	h := start(t, fake(), agent.SessionOptions{Cwd: t.TempDir()})
	evs := h.turn("edit", agent.DecisionDeny)
	edit := agenttest.CompletedItems(evs, agent.ItemToolCall)[0]
	if edit.Status != agent.StatusDeclined || edit.Tool.Output != "chose no" {
		t.Fatalf("edit = %+v %+v", edit, edit.Tool)
	}
	agenttest.CheckInvariants(t, h.sink.Events())
}

func TestResumeLoadsWithoutReplaying(t *testing.T) {
	h := start(t, fake(), agent.SessionOptions{Cwd: t.TempDir(), ResumeID: "old-session"})
	started := h.sink.WaitFor(t, agenttest.Of(agent.EventSessionStarted)).Session
	if started.ProviderSessionID != "old-session" {
		t.Fatalf("session = %+v", started)
	}
	evs := h.turn("run", agent.DecisionAllow)
	for _, e := range h.sink.Events() {
		if e.Item != nil && strings.Contains(e.Item.Text, "old") {
			t.Fatalf("replayed history leaked: %+v", e.Item)
		}
	}
	if last(evs).Status != agent.TurnCompleted {
		t.Fatal(last(evs))
	}
	agenttest.CheckInvariants(t, h.sink.Events())
}

func TestUnsupportedRequestsAreRefused(t *testing.T) {
	h := start(t, fake(), agent.SessionOptions{Cwd: t.TempDir()})
	msgs := agenttest.CompletedItems(h.turn("fs", agent.DecisionAllow), agent.ItemMessage)
	if len(msgs) != 1 || !strings.Contains(msgs[0].Text, "fs error") {
		t.Fatalf("messages = %+v", msgs)
	}
}

func TestStopReasons(t *testing.T) {
	h := start(t, fake(), agent.SessionOptions{Cwd: t.TempDir()})
	if r := last(h.turn("refuse", agent.DecisionAllow)); r.Status != agent.TurnFailed || !strings.Contains(r.Error, "declined") {
		t.Fatalf("refusal = %+v", r)
	}
}

func TestCrashEndsTheTurn(t *testing.T) {
	h := start(t, fake(), agent.SessionOptions{Cwd: t.TempDir()})
	from := h.sink.Mark()
	if err := h.sess.Send(context.Background(), agent.Input{Text: "crash"}); err != nil {
		t.Fatal(err)
	}
	e := h.sink.WaitFrom(t, from, 10*time.Second, agenttest.Of(agent.EventError))
	if !e.Error.Fatal || !strings.HasPrefix(e.Error.Message, "Fake exited unexpectedly") {
		t.Fatalf("error = %+v", e.Error)
	}
	if r := *h.sink.WaitFrom(t, from, 10*time.Second, agenttest.Of(agent.EventTurnCompleted)).Turn; r.Status != agent.TurnFailed {
		t.Fatalf("turn = %+v", r)
	}
	agenttest.CheckInvariants(t, h.sink.Events())
}
