package codex

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/agent/agenttest"
	"github.com/ramezj/lou/internal/jsonrpc"
)

func testTranslator() *translator {
	t := newTranslator()
	n := 0
	t.newID = func() string { n++; return fmt.Sprintf("id%d", n) }
	t.now = func() time.Time { return time.Unix(0, 0) }
	return t
}

// replay feeds a recorded app-server transcript through a translator,
// answering every approval with decide.
func replay(t *testing.T, file string, decide agent.DecisionKind) ([]agent.Event, []reply) {
	t.Helper()
	f, err := os.Open(file)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	tr := testTranslator()
	var evs []agent.Event
	var replies []reply
	evs = append(evs, tr.BeginTurn().events...)
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	for sc.Scan() {
		var m jsonrpc.Message
		if err := json.Unmarshal(sc.Bytes(), &m); err != nil {
			t.Fatalf("bad line: %v", err)
		}
		var o out
		if len(m.ID) > 0 {
			o = tr.Request(m.ID, m.Method, m.Params)
		} else {
			o = tr.Notify(m.Method, m.Params)
		}
		evs, replies = append(evs, o.events...), append(replies, o.replies...)
		for _, e := range o.events {
			if e.Kind == agent.EventApprovalRequested {
				a, err := tr.Approve(e.Approval.ID, agent.Decision{Kind: decide})
				if err != nil {
					t.Fatal(err)
				}
				evs, replies = append(evs, a.events...), append(replies, a.replies...)
			}
		}
	}
	agenttest.CheckInvariants(t, evs)
	return evs, replies
}

func kinds(evs []agent.Event) string {
	var b []string
	for _, e := range evs {
		if e.Kind == agent.EventItemDelta {
			continue
		}
		s := string(e.Kind)
		if e.Item != nil {
			s += ":" + string(e.Item.Kind)
		}
		b = append(b, s)
	}
	return strings.Join(b, " ")
}

func completed(evs []agent.Event, kind agent.ItemKind) []*agent.Item {
	var out []*agent.Item
	for _, e := range evs {
		if e.Kind == agent.EventItemCompleted && e.Item.Kind == kind {
			out = append(out, e.Item)
		}
	}
	return out
}

func TestCommandTurn(t *testing.T) {
	evs, replies := replay(t, "testdata/command.jsonl", agent.DecisionAllow)

	want := "turn.started item.started:message item.completed:message item.started:tool_call approval.requested approval.resolved " +
		"item.completed:tool_call usage item.started:message item.completed:message usage turn.completed"
	if got := kinds(evs); got != want {
		t.Fatalf("events:\n got %s\nwant %s", got, want)
	}

	msgs := completed(evs, agent.ItemMessage)
	if msgs[0].Text != "I’ll create `hello.txt` and run the command." || msgs[1].Role != agent.RoleAssistant {
		t.Fatalf("messages = %+v %+v", msgs[0], msgs[1])
	}
	// Streamed deltas add up to the final text.
	var streamed strings.Builder
	for _, e := range evs {
		if e.Kind == agent.EventItemDelta && e.ItemID == msgs[0].ID {
			streamed.WriteString(e.Delta.Text)
		}
	}
	if streamed.String() != msgs[0].Text {
		t.Fatalf("streamed %q, final %q", streamed.String(), msgs[0].Text)
	}

	tool := completed(evs, agent.ItemToolCall)[0]
	if tool.Status != agent.StatusCompleted || tool.Tool.Kind != agent.ToolCommand || tool.Tool.Output != "hi" ||
		tool.Tool.ExitCode == nil || *tool.Tool.ExitCode != 0 {
		t.Fatalf("tool = %+v %+v", tool, tool.Tool)
	}
	if strings.Contains(tool.Tool.Command, "powershell.exe") || !strings.HasPrefix(tool.Tool.Title, "[System.IO.File]::WriteAllText") {
		t.Fatalf("command should be the unwrapped one: %q / %q", tool.Tool.Command, tool.Tool.Title)
	}

	if len(replies) != 1 || string(replies[0].id) != "0" || replies[0].result.(approvalResponse).Decision != "accept" {
		t.Fatalf("replies = %+v", replies)
	}

	var input int64
	for _, e := range evs {
		if e.Kind == agent.EventUsage {
			input += e.Usage.InputTokens + e.Usage.CacheReadTokens
		}
	}
	if input != 53240 {
		t.Fatalf("input tokens = %d, want Codex's total 53240", input)
	}

	last := evs[len(evs)-1]
	if last.Turn.Status != agent.TurnCompleted || last.Turn.DurationMs != 67866 || last.TurnID != "id1" {
		t.Fatalf("turn = %+v (%s)", last.Turn, last.TurnID)
	}
}

func TestEditTurnCarriesChanges(t *testing.T) {
	evs, replies := replay(t, "testdata/edit.jsonl", agent.DecisionAllowSession)

	var edit *agent.Item
	for _, it := range completed(evs, agent.ItemToolCall) {
		if it.Tool.Kind == agent.ToolFileChange {
			edit = it
		}
	}
	if edit == nil {
		t.Fatal("no file change")
	}
	c := edit.Tool.Changes
	if len(c) != 2 || c[0].Kind != agent.FileUpdate || !strings.HasPrefix(c[0].Diff, "@@ -1 +1 @@") ||
		c[1].Kind != agent.FileAdd || c[1].Diff != "a\nb\n" {
		t.Fatalf("changes = %+v", c)
	}
	if edit.Tool.Title != "hello.txt and 1 more" || len(edit.Tool.Paths) != 2 {
		t.Fatalf("title %q paths %v", edit.Tool.Title, edit.Tool.Paths)
	}

	var asked *agent.ApprovalRequest
	for _, e := range evs {
		if e.Kind == agent.EventApprovalRequested {
			asked = e.Approval
		}
	}
	if asked == nil || asked.Tool.Kind != agent.ToolFileChange || len(asked.Tool.Changes) != 2 {
		t.Fatalf("approval should show the edit: %+v", asked)
	}
	if replies[0].result.(approvalResponse).Decision != "acceptForSession" {
		t.Fatalf("reply = %+v", replies[0])
	}
}

func TestUnknownRequestIsRefused(t *testing.T) {
	tr := testTranslator()
	o := tr.Request(json.RawMessage(`5`), "item/tool/requestUserInput", json.RawMessage(`{}`))
	if len(o.events) != 0 || len(o.replies) != 1 || o.replies[0].err == nil || string(o.replies[0].id) != "5" {
		t.Fatalf("out = %+v", o)
	}
}

func TestDeclinedAndInterrupted(t *testing.T) {
	tr := testTranslator()
	tr.BeginTurn()
	tr.Notify("item/started", json.RawMessage(`{"item":{"type":"commandExecution","id":"c1","command":"rm -rf x","status":"inProgress","commandActions":[]}}`))
	o := tr.Request(json.RawMessage(`1`), "item/commandExecution/requestApproval", json.RawMessage(`{"itemId":"c1"}`))
	id := o.events[0].Approval.ID
	a, _ := tr.Approve(id, agent.Decision{Kind: agent.DecisionDeny})
	if a.replies[0].result.(approvalResponse).Decision != "decline" {
		t.Fatalf("reply = %+v", a.replies[0])
	}
	o = tr.Notify("item/completed", json.RawMessage(`{"item":{"type":"commandExecution","id":"c1","command":"rm -rf x","status":"declined","commandActions":[]}}`))
	if o.events[0].Item.Status != agent.StatusDeclined {
		t.Fatalf("status = %s", o.events[0].Item.Status)
	}

	// An interrupt ends the turn as interrupted, settling open items.
	tr.Notify("item/started", json.RawMessage(`{"item":{"type":"agentMessage","id":"m1","text":""}}`))
	tr.TurnAccepted("t1")
	if tr.Interrupt() != "t1" {
		t.Fatal("interrupt should target Codex's turn id")
	}
	o = tr.Notify("turn/completed", json.RawMessage(`{"turn":{"id":"t1","status":"interrupted","durationMs":5}}`))
	if kinds(o.events) != "item.completed:message turn.completed" || o.events[1].Turn.Status != agent.TurnInterrupted {
		t.Fatalf("events = %s %+v", kinds(o.events), o.events[1].Turn)
	}
}

func TestReasoningUsesOneStream(t *testing.T) {
	tr := testTranslator()
	tr.BeginTurn()
	tr.Notify("item/started", json.RawMessage(`{"item":{"type":"reasoning","id":"r1","summary":[],"content":[]}}`))
	tr.Notify("item/reasoning/summaryTextDelta", json.RawMessage(`{"itemId":"r1","delta":"Plan"}`))
	o := tr.Notify("item/reasoning/textDelta", json.RawMessage(`{"itemId":"r1","delta":"raw"}`))
	if len(o.events) != 0 {
		t.Fatal("raw text must not mix into a summary stream")
	}
	tr.Notify("item/reasoning/summaryPartAdded", json.RawMessage(`{"itemId":"r1"}`))
	tr.Notify("item/reasoning/summaryTextDelta", json.RawMessage(`{"itemId":"r1","delta":"Next"}`))
	o = tr.Notify("item/completed", json.RawMessage(`{"item":{"type":"reasoning","id":"r1","summary":["Plan","Next"],"content":[]}}`))
	if o.events[0].Item.Text != "Plan\n\nNext" {
		t.Fatalf("text = %q", o.events[0].Item.Text)
	}
}

func TestExitedFailsTheTurn(t *testing.T) {
	tr := testTranslator()
	tr.BeginTurn()
	o := tr.Exited("boom")
	if kinds(o.events) != "error turn.completed" || !o.events[0].Error.Fatal || o.events[1].Turn.Status != agent.TurnFailed {
		t.Fatalf("events = %s", kinds(o.events))
	}
}

func TestEmptyReasoningIsHidden(t *testing.T) {
	tr := testTranslator()
	tr.BeginTurn()
	o := tr.Notify("item/started", json.RawMessage(`{"item":{"type":"reasoning","id":"r1","summary":[],"content":[]}}`))
	o2 := tr.Notify("item/completed", json.RawMessage(`{"item":{"type":"reasoning","id":"r1","summary":[],"content":[]}}`))
	if len(o.events)+len(o2.events) != 0 {
		t.Fatalf("empty reasoning should not show: %s %s", kinds(o.events), kinds(o2.events))
	}
	// Reasoning that only arrives complete still shows, opened then closed.
	tr.Notify("item/started", json.RawMessage(`{"item":{"type":"reasoning","id":"r2","summary":[],"content":[]}}`))
	o = tr.Notify("item/completed", json.RawMessage(`{"item":{"type":"reasoning","id":"r2","summary":["Thought"],"content":[]}}`))
	if kinds(o.events) != "item.started:reasoning item.completed:reasoning" || o.events[1].Item.Text != "Thought" {
		t.Fatalf("events = %s", kinds(o.events))
	}
	o = tr.Notify("turn/completed", json.RawMessage(`{"turn":{"id":"t","status":"completed"}}`))
	agenttest.CheckInvariants(t, append([]agent.Event{{Kind: agent.EventTurnStarted}}, o.events...))
}

func TestUsageAfterTheTurnIsDropped(t *testing.T) {
	tr := testTranslator()
	o := tr.Notify("thread/tokenUsage/updated", json.RawMessage(`{"tokenUsage":{"last":{"inputTokens":5,"outputTokens":1}}}`))
	if len(o.events) != 0 {
		t.Fatalf("events = %s", kinds(o.events))
	}
}

func TestEffortLabel(t *testing.T) {
	for in, want := range map[string]string{"low": "Low", "xhigh": "Extra high", "max": "Max", "": ""} {
		if got := effortLabel(in); got != want {
			t.Errorf("effortLabel(%q) = %q, want %q", in, got, want)
		}
	}
}
