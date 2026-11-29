package claudecode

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

// TestLive runs a real conversation against the installed claude CLI.
// It costs a little usage, so it only runs when asked:
//
//	LOU_LIVE_CLAUDE=1 go test ./internal/providers/claudecode -run TestLive -v
//
// It checks phase 1's exit criteria end to end: several turns in one
// session, an approved file write, a denied command, and an interrupt that
// keeps the session usable.
func TestLive(t *testing.T) {
	if os.Getenv("LOU_LIVE_CLAUDE") == "" {
		t.Skip("set LOU_LIVE_CLAUDE=1 to run against the real claude CLI")
	}
	p := New()
	if st := p.Detect(context.Background()); !st.Available {
		t.Skip(st.Message)
	}
	dir := t.TempDir()
	s := agenttest.NewSink()
	sess, err := p.StartSession(context.Background(), agent.SessionOptions{Cwd: dir, Model: "haiku"}, s.Emit)
	if err != nil {
		t.Fatal(err)
	}
	defer sess.Close()
	ctx := context.Background()
	const timeout = 2 * time.Minute
	t.Cleanup(func() {
		if !t.Failed() {
			return
		}
		for _, e := range s.Events() {
			line := string(e.Kind)
			switch {
			case e.Item != nil && e.Item.Tool != nil:
				line += " tool=" + e.Item.Tool.Name + " status=" + string(e.Item.Status)
			case e.Item != nil:
				line += " " + string(e.Item.Kind) + " " + e.Item.Text
			case e.Approval != nil:
				line += " for " + e.Approval.Tool.Name
			case e.Turn != nil:
				line += " " + string(e.Turn.Status) + " " + e.Turn.Error
			}
			if e.Kind != agent.EventItemDelta {
				t.Log(line)
			}
		}
	})

	// send starts a turn and returns the event index it started at, so
	// later waits only look at this turn's events.
	send := func(text string) int {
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
	answer := func(from int, d agent.DecisionKind) agent.ApprovalRequest {
		t.Helper()
		e := s.WaitFrom(t, from, timeout, agenttest.Of(agent.EventApprovalRequested))
		if err := sess.RespondApproval(ctx, e.Approval.ID, agent.Decision{Kind: d}); err != nil {
			t.Fatal(err)
		}
		return *e.Approval
	}

	// Turn 1: an approved write.
	from := send("Use the Write tool to create a file named note.txt whose entire content is the single word marigold (no punctuation, no newline). Then reply DONE.")
	if req := answer(from, agent.DecisionAllow); req.Tool.Kind != agent.ToolFileChange {
		t.Fatalf("turn 1 approval was for %+v, want a file change", req.Tool)
	}
	if r := waitTurn(from); r.Status != agent.TurnCompleted {
		t.Fatalf("turn 1: %+v", r)
	}
	if b, err := os.ReadFile(filepath.Join(dir, "note.txt")); err != nil || !strings.Contains(string(b), "marigold") {
		t.Fatalf("note.txt = %q, %v", b, err)
	}

	// Turn 2: a denied command.
	from = send("Use your shell tool (Bash or PowerShell) to run exactly this command: mkdir made-by-lou. If it is denied, reply DENIED and do nothing else.")
	if req := answer(from, agent.DecisionDeny); req.Tool.Kind != agent.ToolCommand {
		t.Fatalf("turn 2 approval was for %+v, want a command", req.Tool)
	}
	if r := waitTurn(from); r.Status != agent.TurnCompleted {
		t.Fatalf("turn 2: %+v", r)
	}

	// Turn 3: interrupted once output starts streaming.
	from = send("Write a 500 word story about a lighthouse.")
	s.WaitFrom(t, from, timeout, agenttest.Of(agent.EventItemStarted))
	if err := sess.Interrupt(ctx); err != nil {
		t.Fatal(err)
	}
	if r := waitTurn(from); r.Status != agent.TurnInterrupted {
		t.Fatalf("turn 3: %+v, want interrupted", r)
	}

	// Turn 4: the session still works and remembers earlier turns.
	from = send("What single word did you write into note.txt? Reply with just that word.")
	if r := waitTurn(from); r.Status != agent.TurnCompleted {
		t.Fatalf("turn 4: %+v", r)
	}

	evs := s.Events()
	agenttest.CheckInvariants(t, evs)
	msgs := agenttest.CompletedItems(evs, agent.ItemMessage)
	if last := msgs[len(msgs)-1].Text; !strings.Contains(strings.ToLower(last), "marigold") {
		t.Fatalf("lost context after interrupt; last reply %q", last)
	}
	var cost float64
	for _, e := range evs {
		if e.Kind == agent.EventUsage && e.Usage.CostUSD != nil {
			cost += *e.Usage.CostUSD
		}
	}
	t.Logf("4 turns, %d events, reported cost $%.4f", len(evs), cost)
}
