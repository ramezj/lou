package claudecode

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/agent/agenttest"
)

// The test binary doubles as a fake `claude`: when LOU_FAKE_CLAUDE is set it
// replays a fixture over real stdio instead of running tests. "<" lines are
// written to stdout; at each ">" line it waits for lou to write something.
// This exercises process spawning, pipes and shutdown without an account.
func TestMain(m *testing.M) {
	if fixture := os.Getenv("LOU_FAKE_CLAUDE"); fixture != "" {
		os.Exit(fakeClaude(fixture))
	}
	os.Exit(m.Run())
}

func fakeClaude(fixture string) int {
	if !strings.Contains(strings.Join(os.Args, " "), "--permission-prompt-tool stdio") {
		fmt.Fprintln(os.Stderr, "fake claude: missing --permission-prompt-tool stdio")
		return 2
	}
	data, err := os.ReadFile(fixture)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 2
	}
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 1<<20), 16<<20)
	for _, l := range strings.Split(string(data), "\n") {
		switch {
		case strings.HasPrefix(l, "< "):
			fmt.Println(l[2:])
		case strings.HasPrefix(l, "> "):
			if !in.Scan() {
				return 0 // lou closed stdin
			}
		}
	}
	if os.Getenv("LOU_FAKE_CLAUDE_CRASH") != "" {
		fmt.Fprintln(os.Stderr, "fatal: simulated crash")
		return 3
	}
	for in.Scan() { // stay alive like the real CLI until stdin closes
	}
	return 0
}

func fakeProvider(t *testing.T, fixture string, extraEnv ...string) *Provider {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	abs, _ := filepath.Abs(filepath.Join("testdata", fixture+".jsonl"))
	return &Provider{Path: exe, ExtraEnv: append([]string{"LOU_FAKE_CLAUDE=" + abs}, extraEnv...)}
}

func start(t *testing.T, p *Provider) (agent.Session, *agenttest.Sink) {
	t.Helper()
	s := agenttest.NewSink()
	sess, err := p.StartSession(context.Background(), agent.SessionOptions{Cwd: t.TempDir(), Model: "haiku"}, s.Emit)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sess.Close() })
	return sess, s
}

func TestSessionApprovalOverStdio(t *testing.T) {
	sess, s := start(t, fakeProvider(t, "allow"))
	ctx := context.Background()
	if err := sess.Send(ctx, agent.Input{Text: "create hello.txt"}); err != nil {
		t.Fatal(err)
	}
	// A second message while the turn runs is rejected.
	if err := sess.Send(ctx, agent.Input{Text: "again"}); err != errBusy {
		t.Fatalf("second send: %v, want errBusy", err)
	}
	req := s.WaitFor(t, agenttest.Of(agent.EventApprovalRequested))
	if err := sess.RespondApproval(ctx, req.Approval.ID, agent.Decision{Kind: agent.DecisionAllow}); err != nil {
		t.Fatal(err)
	}
	done := s.WaitFor(t, agenttest.Of(agent.EventTurnCompleted))
	if done.Turn.Status != agent.TurnCompleted {
		t.Fatalf("turn = %+v", done.Turn)
	}
	// The turn is over, so the session accepts the next message.
	evs := s.Events()
	agenttest.CheckInvariants(t, evs)
}

func TestSessionInterruptAndContinue(t *testing.T) {
	sess, s := start(t, fakeProvider(t, "interrupt"))
	ctx := context.Background()
	_ = sess.Send(ctx, agent.Input{Text: "remember 42, then a long story"})
	s.WaitFor(t, agenttest.Of(agent.EventItemStarted))
	if err := sess.Interrupt(ctx); err != nil {
		t.Fatal(err)
	}
	first := s.WaitFor(t, agenttest.Of(agent.EventTurnCompleted))
	if first.Turn.Status != agent.TurnInterrupted {
		t.Fatalf("first turn = %+v", first.Turn)
	}
	if err := sess.Send(ctx, agent.Input{Text: "what number?"}); err != nil {
		t.Fatal(err)
	}
	second := s.WaitFor(t, func(e agent.Event) bool {
		return e.Kind == agent.EventTurnCompleted && e.Turn.Status == agent.TurnCompleted
	})
	_ = second
}

func TestSessionCrashIsReported(t *testing.T) {
	sess, s := start(t, fakeProvider(t, "text", "LOU_FAKE_CLAUDE_CRASH=1"))
	_ = sess.Send(context.Background(), agent.Input{Text: "hi"})
	s.WaitFor(t, agenttest.Of(agent.EventTurnCompleted))
	// After the turn the fake exits with an error; lou reports it as fatal.
	e := s.WaitFor(t, func(e agent.Event) bool { return e.Kind == agent.EventError })
	if !e.Error.Fatal || !strings.Contains(e.Error.Message, "simulated crash") {
		t.Fatalf("error = %+v", e.Error)
	}
	if err := sess.Send(context.Background(), agent.Input{Text: "again"}); err != errDead {
		t.Fatalf("send after crash: %v, want errDead", err)
	}
}

func TestSessionCloseStopsProcess(t *testing.T) {
	sess, _ := start(t, fakeProvider(t, "text"))
	done := make(chan error, 1)
	go func() { done <- sess.Close() }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Close hung")
	}
}

func TestBuildArgs(t *testing.T) {
	got := strings.Join(buildArgs(agent.SessionOptions{Model: "opus", PermissionMode: "plan", Effort: "max", ResumeID: "abc"}), " ")
	for _, want := range []string{"--input-format stream-json", "--output-format stream-json", "--permission-prompt-tool stdio", "--model opus", "--permission-mode plan", "--effort max", "--resume abc"} {
		if !strings.Contains(got, want) {
			t.Errorf("args %q missing %q", got, want)
		}
	}
	if strings.Contains(strings.Join(buildArgs(agent.SessionOptions{Model: defaultModel}), " "), "--model") {
		t.Error("default model should not pass --model")
	}
	if strings.Contains(strings.Join(buildArgs(agent.SessionOptions{}), " "), "--effort") {
		t.Error("no effort should leave Claude Code's default")
	}
}
