package codex

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/agent/agenttest"
)

// TestLive runs a real conversation against the installed codex CLI. It
// uses a little of your plan, so it only runs when asked:
//
//	LOU_LIVE_CODEX=1 go test ./internal/providers/codex -run TestLive -v
//
// It checks the same things as Claude Code's live test: an approved edit,
// a denied command, and an interrupt that keeps the session usable. Between
// the first two turns the thread is resumed in a new process with another
// permission mode, the way lou applies a settings change.
func TestLive(t *testing.T) {
	if os.Getenv("LOU_LIVE_CODEX") == "" {
		t.Skip("set LOU_LIVE_CODEX=1 to run against the real codex CLI")
	}
	p := New()
	if st := p.Detect(context.Background()); !st.Available {
		t.Skip(st.Message)
	}
	models, _ := p.Models(context.Background())
	if len(models) < 2 {
		t.Fatalf("models = %+v, want Codex's list", models)
	}

	dir := t.TempDir()
	ctx := context.Background()
	const timeout = 3 * time.Minute
	s := agenttest.NewSink()
	sess, err := p.StartSession(ctx, agent.SessionOptions{Cwd: dir, PermissionMode: "read-only"}, s.Emit)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sess.Close() })
	t.Cleanup(func() {
		if !t.Failed() {
			return
		}
		for _, e := range s.Events() {
			line := string(e.Kind)
			switch {
			case e.Item != nil && e.Item.Tool != nil:
				line += " tool=" + e.Item.Tool.Title + " status=" + string(e.Item.Status)
			case e.Item != nil:
				line += " " + string(e.Item.Kind) + " " + e.Item.Text
			case e.Approval != nil:
				line += " for " + e.Approval.Tool.Title
			case e.Turn != nil:
				line += " " + string(e.Turn.Status) + " " + e.Turn.Error
			}
			if e.Kind != agent.EventItemDelta {
				t.Log(line)
			}
		}
	})

	send := func(sess agent.Session, text string) int {
		t.Helper()
		from := s.Mark()
		if err := sess.Send(ctx, agent.Input{Text: text}); err != nil {
			t.Fatal(err)
		}
		return from
	}
	waitTurn := func(from int) agent.TurnResult {
		t.Helper()
		return *s.WaitFrom(t, from, timeout, agenttest.Of(agent.EventTurnCompleted)).Turn
	}
	// finish answers every approval until the turn ends (the model may
	// ask more than once, e.g. to fix up a file it just wrote) and returns
	// the result with the approvals it saw.
	finish := func(sess agent.Session, from int, d agent.DecisionKind) (agent.TurnResult, []agent.ApprovalRequest) {
		t.Helper()
		var asked []agent.ApprovalRequest
		for i := from; ; i++ {
			e := s.WaitFrom(t, i, timeout, func(e agent.Event) bool {
				return e.Kind == agent.EventApprovalRequested || e.Kind == agent.EventTurnCompleted
			})
			if e.Kind == agent.EventTurnCompleted {
				return *e.Turn, asked
			}
			asked = append(asked, *e.Approval)
			if err := sess.RespondApproval(ctx, e.Approval.ID, agent.Decision{Kind: d}); err != nil {
				t.Fatal(err)
			}
			i = indexOf(s.Events(), e.Approval.ID)
		}
	}
	askedFor := func(asked []agent.ApprovalRequest, kind agent.ToolKind) bool {
		for _, a := range asked {
			if a.Tool.Kind == kind {
				return true
			}
		}
		return false
	}

	started := s.WaitFor(t, agenttest.Of(agent.EventSessionStarted)).Session
	if started.ProviderSessionID == "" {
		t.Fatal("no thread id")
	}

	// Turn 1: an approved edit (read-only mode makes Codex ask).
	from := send(sess, "Use your apply_patch tool to create a file named note.txt whose entire content is the single word marigold. Then reply DONE.")
	if r, asked := finish(sess, from, agent.DecisionAllow); r.Status != agent.TurnCompleted || !askedFor(asked, agent.ToolFileChange) {
		t.Fatalf("turn 1: %+v, approvals %+v; want a file change approved", r, asked)
	}
	if b, err := os.ReadFile(filepath.Join(dir, "note.txt")); err != nil || !strings.Contains(string(b), "marigold") {
		t.Fatalf("note.txt = %q, %v", b, err)
	}
	if err := sess.Close(); err != nil {
		t.Fatal(err)
	}

	// Resume in "Ask before commands", which asks before running anything
	// that isn't read-only.
	sess, err = p.StartSession(ctx, agent.SessionOptions{Cwd: dir, PermissionMode: "untrusted", ResumeID: started.ProviderSessionID}, s.Emit)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sess.Close() })

	// Turn 2: a denied command.
	from = send(sess, "Run exactly this shell command: mkdir made-by-lou. If it is denied, reply DENIED and do nothing else.")
	if r, asked := finish(sess, from, agent.DecisionDeny); r.Status != agent.TurnCompleted || !askedFor(asked, agent.ToolCommand) {
		t.Fatalf("turn 2: %+v, approvals %+v; want a command denied", r, asked)
	}
	if _, err := os.Stat(filepath.Join(dir, "made-by-lou")); err == nil {
		t.Fatal("the denied command ran")
	}

	// Turn 3: interrupted once output starts streaming.
	from = send(sess, "Write a 600 word story about a lighthouse. Do not use any tools.")
	s.WaitFrom(t, from, timeout, agenttest.Of(agent.EventItemDelta))
	if err := sess.Interrupt(ctx); err != nil {
		t.Fatal(err)
	}
	if r := waitTurn(from); r.Status != agent.TurnInterrupted {
		t.Fatalf("turn 3: %+v, want interrupted", r)
	}

	// Turn 4: the session still works and remembers the first process.
	from = send(sess, "What single word did you write into note.txt? Reply with just that word and do not use any tools.")
	if r := waitTurn(from); r.Status != agent.TurnCompleted {
		t.Fatalf("turn 4: %+v", r)
	}

	evs := s.Events()
	agenttest.CheckInvariants(t, evs)
	msgs := agenttest.CompletedItems(evs, agent.ItemMessage)
	if last := msgs[len(msgs)-1].Text; !strings.Contains(strings.ToLower(last), "marigold") {
		t.Fatalf("lost context; last reply %q", last)
	}
	t.Logf("4 turns, %d events", len(evs))
}

// indexOf returns the index of the approval request with the given id.
func indexOf(evs []agent.Event, approvalID string) int {
	for i, e := range evs {
		if e.Kind == agent.EventApprovalRequested && e.Approval.ID == approvalID {
			return i
		}
	}
	return len(evs)
}
