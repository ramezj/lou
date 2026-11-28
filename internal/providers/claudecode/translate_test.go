package claudecode

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ramezj/lou/internal/agent"
)

// Fixtures in testdata/ are real Claude Code transcripts (sanitized).
// Lines starting with "<" came from claude; lines starting with ">" are what
// was sent to it. Replaying them checks both directions of the protocol.

type fixtureLine struct {
	out bool // true: claude → lou ("<"), false: lou → claude (">")
	raw []byte
	msg map[string]any
}

func loadFixture(t *testing.T, name string) []fixtureLine {
	t.Helper()
	f, err := os.Open(filepath.Join("testdata", name+".jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var lines []fixtureLine
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 16<<20)
	for sc.Scan() {
		l := sc.Text()
		if len(l) < 2 {
			continue
		}
		fl := fixtureLine{out: l[0] == '<', raw: []byte(l[2:])}
		if err := json.Unmarshal(fl.raw, &fl.msg); err != nil {
			t.Fatalf("%s: bad fixture line: %v", name, err)
		}
		lines = append(lines, fl)
	}
	return lines
}

// replayTranslator feeds a fixture through a translator, answering
// approvals with decide, and checks lou's replies against the fixture.
func replayTranslator(t *testing.T, name string, decide func(agent.ApprovalRequest) agent.DecisionKind) []agent.Event {
	t.Helper()
	tr := newTranslator()
	n := 0
	tr.newID = func() string { n++; return fmt.Sprintf("id-%d", n) }

	var events []agent.Event
	var pending []agent.ApprovalRequest
	collect := func(o out) {
		for _, e := range o.events {
			if e.Kind == agent.EventApprovalRequested {
				pending = append(pending, *e.Approval)
			}
		}
		events = append(events, o.events...)
	}

	for i, fl := range loadFixture(t, name) {
		if fl.out {
			o := tr.Line(fl.raw)
			if len(o.replies) > 0 {
				t.Fatalf("line %d: unexpected reply %s", i, o.replies[0])
			}
			collect(o)
			continue
		}
		switch fl.msg["type"] {
		case "user":
			collect(tr.BeginTurn())
		case "control_request": // lou interrupted
			tr.Interrupt()
		case "control_response": // lou answered an approval
			if len(pending) == 0 {
				t.Fatalf("line %d: fixture answers an approval lou never raised", i)
			}
			req := pending[0]
			pending = pending[1:]
			o, err := tr.Approve(req.ID, agent.Decision{Kind: decide(req)})
			if err != nil {
				t.Fatal(err)
			}
			collect(o)
			assertReplyMatches(t, o.replies, fl.msg)
		}
	}
	checkInvariants(t, events)
	return events
}

// assertReplyMatches checks lou's control_response against the one in the
// fixture, which is known to work with the real CLI.
func assertReplyMatches(t *testing.T, replies [][]byte, want map[string]any) {
	t.Helper()
	if len(replies) != 1 {
		t.Fatalf("got %d replies, want 1", len(replies))
	}
	var got map[string]any
	_ = json.Unmarshal(replies[0], &got)
	g, w := got["response"].(map[string]any), want["response"].(map[string]any)
	if g["request_id"] != w["request_id"] {
		t.Errorf("request_id = %v, want %v", g["request_id"], w["request_id"])
	}
	gr, wr := g["response"].(map[string]any), w["response"].(map[string]any)
	if gr["behavior"] != wr["behavior"] {
		t.Errorf("behavior = %v, want %v", gr["behavior"], wr["behavior"])
	}
	if (gr["updatedPermissions"] != nil) != (wr["updatedPermissions"] != nil) {
		t.Errorf("updatedPermissions present = %v, want %v", gr["updatedPermissions"] != nil, wr["updatedPermissions"] != nil)
	}
}

// checkInvariants holds for every transcript: items open before they
// close, deltas only touch open items, and turns are well nested.
func checkInvariants(t *testing.T, events []agent.Event) {
	t.Helper()
	open := map[string]bool{}
	inTurn := false
	for i, e := range events {
		switch e.Kind {
		case agent.EventTurnStarted:
			if inTurn {
				t.Errorf("event %d: turn started inside a turn", i)
			}
			inTurn = true
		case agent.EventTurnCompleted:
			if !inTurn {
				t.Errorf("event %d: turn completed outside a turn", i)
			}
			if len(open) > 0 {
				t.Errorf("event %d: turn ended with open items %v", i, open)
			}
			inTurn = false
		case agent.EventItemStarted:
			open[e.ItemID] = true
		case agent.EventItemDelta:
			if !open[e.ItemID] {
				t.Errorf("event %d: delta for item %s that isn't open", i, e.ItemID)
			}
		case agent.EventItemCompleted:
			if !open[e.ItemID] {
				t.Errorf("event %d: completed item %s that never started", i, e.ItemID)
			}
			delete(open, e.ItemID)
		}
		if e.Kind != agent.EventSessionStarted && e.Kind != agent.EventError && !inTurn && e.Kind != agent.EventTurnCompleted {
			t.Errorf("event %d (%s) outside a turn", i, e.Kind)
		}
	}
	if inTurn {
		t.Error("transcript ended mid-turn")
	}
}

func allow(agent.ApprovalRequest) agent.DecisionKind { return agent.DecisionAllow }

func count(events []agent.Event, pred func(agent.Event) bool) int {
	n := 0
	for _, e := range events {
		if pred(e) {
			n++
		}
	}
	return n
}

func of(k agent.EventKind) func(agent.Event) bool {
	return func(e agent.Event) bool { return e.Kind == k }
}

func completedItems(events []agent.Event, kind agent.ItemKind) []agent.Item {
	var out []agent.Item
	for _, e := range events {
		if e.Kind == agent.EventItemCompleted && e.Item.Kind == kind {
			out = append(out, *e.Item)
		}
	}
	return out
}

func turnResults(events []agent.Event) []agent.TurnResult {
	var out []agent.TurnResult
	for _, e := range events {
		if e.Kind == agent.EventTurnCompleted {
			out = append(out, *e.Turn)
		}
	}
	return out
}

func TestTranslateText(t *testing.T) {
	evs := replayTranslator(t, "text", allow)
	if n := count(evs, of(agent.EventSessionStarted)); n != 1 {
		t.Fatalf("session.started ×%d", n)
	}
	msgs := completedItems(evs, agent.ItemMessage)
	if len(msgs) != 1 || strings.TrimSpace(msgs[0].Text) != "pong" {
		t.Fatalf("messages = %+v", msgs)
	}
	// Streamed deltas add up to the final text.
	var streamed strings.Builder
	for _, e := range evs {
		if e.Kind == agent.EventItemDelta && e.ItemID == msgs[0].ID {
			streamed.WriteString(e.Delta.Text)
		}
	}
	if streamed.String() != msgs[0].Text {
		t.Errorf("deltas %q != final %q", streamed.String(), msgs[0].Text)
	}
	for _, e := range evs {
		if e.Kind == agent.EventUsage && (e.Usage.CostUSD == nil || e.Usage.OutputTokens == 0) {
			t.Errorf("usage missing cost or tokens: %+v", e.Usage)
		}
	}
	if r := turnResults(evs); len(r) != 1 || r[0].Status != agent.TurnCompleted {
		t.Fatalf("turns = %+v", r)
	}
}

func TestTranslateAllow(t *testing.T) {
	evs := replayTranslator(t, "allow", allow)
	tools := completedItems(evs, agent.ItemToolCall)
	if len(tools) == 0 {
		t.Fatal("no tool calls")
	}
	var sawWrite bool
	for _, tc := range tools {
		if tc.Status != agent.StatusCompleted {
			t.Errorf("tool %s status %s", tc.Tool.Name, tc.Status)
		}
		if tc.Tool.Name == "Write" {
			sawWrite = true
			if tc.Tool.Kind != agent.ToolFileChange || tc.Tool.Title != "hello.txt" {
				t.Errorf("write tool = %+v", tc.Tool)
			}
		}
	}
	if !sawWrite {
		t.Error("no Write tool call")
	}
	if count(evs, of(agent.EventApprovalRequested)) == 0 || count(evs, of(agent.EventApprovalResolved)) == 0 {
		t.Error("expected an approval round trip")
	}
	if r := turnResults(evs); len(r) != 1 || r[0].Status != agent.TurnCompleted {
		t.Fatalf("turns = %+v", r)
	}
}

func TestTranslateDeny(t *testing.T) {
	evs := replayTranslator(t, "deny", func(agent.ApprovalRequest) agent.DecisionKind { return agent.DecisionDeny })
	tools := completedItems(evs, agent.ItemToolCall)
	if len(tools) != 1 || tools[0].Status != agent.StatusDeclined {
		t.Fatalf("tools = %+v", tools)
	}
	msgs := completedItems(evs, agent.ItemMessage)
	if len(msgs) == 0 || !strings.Contains(msgs[len(msgs)-1].Text, "DENIED") {
		t.Fatalf("messages = %+v", msgs)
	}
}

func TestTranslateInterruptThenContinue(t *testing.T) {
	evs := replayTranslator(t, "interrupt", allow)
	r := turnResults(evs)
	if len(r) != 2 || r[0].Status != agent.TurnInterrupted || r[1].Status != agent.TurnCompleted {
		t.Fatalf("turns = %+v", r)
	}
	msgs := completedItems(evs, agent.ItemMessage)
	if len(msgs) == 0 || !strings.Contains(msgs[len(msgs)-1].Text, "42") {
		t.Fatalf("context lost after interrupt: %+v", msgs)
	}
	if n := count(evs, of(agent.EventSessionStarted)); n != 1 {
		t.Fatalf("session.started ×%d, want 1 (same session)", n)
	}
}

func TestTranslateMultiTurn(t *testing.T) {
	evs := replayTranslator(t, "multiturn", allow)
	r := turnResults(evs)
	if len(r) != 2 || r[0].Status != agent.TurnCompleted || r[1].Status != agent.TurnCompleted {
		t.Fatalf("turns = %+v", r)
	}
	if count(evs, of(agent.EventTurnStarted)) != 2 {
		t.Fatal("want 2 turn.started")
	}
}

func TestTranslateAllowForSession(t *testing.T) {
	var offered bool
	evs := replayTranslator(t, "session_allow", func(req agent.ApprovalRequest) agent.DecisionKind {
		for _, o := range req.Options {
			if o.Decision == agent.DecisionAllowSession {
				offered = true
			}
		}
		return agent.DecisionAllowSession
	})
	if !offered {
		t.Fatal("allow-for-session was not offered")
	}
	// Only the first write asks; the second runs under acceptEdits.
	if n := count(evs, of(agent.EventApprovalRequested)); n != 1 {
		t.Fatalf("approvals = %d, want 1", n)
	}
	if n := len(completedItems(evs, agent.ItemToolCall)); n != 2 {
		t.Fatalf("tool calls = %d, want 2", n)
	}
}

func TestTranslateWithoutPartialMessages(t *testing.T) {
	// Without --include-partial-messages, blocks arrive only as complete
	// "assistant" messages; items must still start and complete.
	tr := newTranslator()
	o := tr.BeginTurn()
	o2 := tr.Line([]byte(`{"type":"assistant","message":{"id":"m1","role":"assistant","content":[{"type":"text","text":"hi"}]}}`))
	o3 := tr.Line([]byte(`{"type":"result","subtype":"success","result":"hi","usage":{"input_tokens":1,"output_tokens":1}}`))
	evs := append(append(o.events, o2.events...), o3.events...)
	checkInvariants(t, evs)
	if msgs := completedItems(evs, agent.ItemMessage); len(msgs) != 1 || msgs[0].Text != "hi" {
		t.Fatalf("messages = %+v", msgs)
	}
}

func TestTranslateUnknownInput(t *testing.T) {
	tr := newTranslator()
	for _, l := range []string{`not json`, `{"type":"brand_new_event","x":1}`, `{"type":"system","subtype":"something_new"}`} {
		if o := tr.Line([]byte(l)); len(o.events) != 0 || len(o.replies) != 0 {
			t.Errorf("%s produced %+v", l, o)
		}
	}
	// Unknown control requests are refused, so claude never waits forever.
	o := tr.Line([]byte(`{"type":"control_request","request_id":"r1","request":{"subtype":"hook_callback"}}`))
	if len(o.replies) != 1 || !strings.Contains(string(o.replies[0]), `"subtype":"error"`) || !strings.Contains(string(o.replies[0]), `"r1"`) {
		t.Fatalf("replies = %s", o.replies)
	}
}

func TestTranslateFailedTurn(t *testing.T) {
	tr := newTranslator()
	tr.BeginTurn()
	o := tr.Line([]byte(`{"type":"result","subtype":"error_during_execution","is_error":true,"errors":["Invalid API key"]}`))
	r := turnResults(o.events)
	if len(r) != 1 || r[0].Status != agent.TurnFailed || r[0].Error != "Invalid API key" {
		t.Fatalf("turns = %+v", r)
	}
}

func TestTranslateExitedMidTurn(t *testing.T) {
	tr := newTranslator()
	evs := tr.BeginTurn().events
	evs = append(evs, tr.Line([]byte(`{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text"}}}`)).events...)
	evs = append(evs, tr.Exited("boom").events...)
	checkInvariants(t, evs)
	if count(evs, func(e agent.Event) bool { return e.Kind == agent.EventError && e.Error.Fatal }) != 1 {
		t.Fatal("want one fatal error")
	}
	if r := turnResults(evs); len(r) != 1 || r[0].Status != agent.TurnFailed {
		t.Fatalf("turns = %+v", r)
	}
}

func TestToolCallMapping(t *testing.T) {
	cases := []struct {
		name  string
		input map[string]any
		kind  agent.ToolKind
		title string
	}{
		{"Bash", map[string]any{"command": "npm test\nnpm run lint"}, agent.ToolCommand, "npm test …"},
		{"PowerShell", map[string]any{"command": "Get-ChildItem"}, agent.ToolCommand, "Get-ChildItem"},
		{"Edit", map[string]any{"file_path": filepath.Join("src", "app.ts")}, agent.ToolFileChange, "app.ts"},
		// Paths of either style work on any OS.
		{"Write", map[string]any{"file_path": `C:\work\notes\todo.md`}, agent.ToolFileChange, "todo.md"},
		{"Read", map[string]any{"file_path": "/home/me/project/main.go"}, agent.ToolRead, "main.go"},
		{"Read", map[string]any{"file_path": "README.md"}, agent.ToolRead, "README.md"},
		{"Grep", map[string]any{"pattern": "TODO"}, agent.ToolSearch, "TODO"},
		{"WebFetch", map[string]any{"url": "https://example.com"}, agent.ToolWeb, "https://example.com"},
		{"mcp__github__create_issue", map[string]any{}, agent.ToolMCP, "github › create_issue"},
		{"Task", map[string]any{"description": "Explore the repo"}, agent.ToolOther, "Explore the repo"},
	}
	for _, c := range cases {
		tc := toolCall(c.name, c.input)
		if tc.Kind != c.kind || tc.Title != c.title {
			t.Errorf("%s: kind=%s title=%q, want %s %q", c.name, tc.Kind, tc.Title, c.kind, c.title)
		}
	}
}
