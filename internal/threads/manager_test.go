package threads

import (
	"context"
	"encoding/json"
	"sync"
	"testing"
	"time"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/providers/fake"
	"github.com/ramezj/lou/internal/store"
)

// recorder is a Sink that collects events and lets tests wait for one.
type recorder struct {
	mu     sync.Mutex
	events []agent.Event
	notify chan struct{}
}

func newRecorder() *recorder { return &recorder{notify: make(chan struct{}, 1024)} }

func (r *recorder) sink(_ string, raw json.RawMessage) {
	var e agent.Event
	if err := json.Unmarshal(raw, &e); err != nil {
		panic(err)
	}
	r.mu.Lock()
	r.events = append(r.events, e)
	r.mu.Unlock()
	r.notify <- struct{}{}
}

// waitFor blocks until an event matching pred arrives, and returns it.
func (r *recorder) waitFor(t *testing.T, pred func(agent.Event) bool) agent.Event {
	t.Helper()
	deadline := time.After(5 * time.Second)
	seen := 0
	for {
		r.mu.Lock()
		for ; seen < len(r.events); seen++ {
			if pred(r.events[seen]) {
				e := r.events[seen]
				r.mu.Unlock()
				return e
			}
		}
		r.mu.Unlock()
		select {
		case <-r.notify:
		case <-deadline:
			t.Fatal("timed out waiting for event")
		}
	}
}

func kind(k agent.EventKind) func(agent.Event) bool {
	return func(e agent.Event) bool { return e.Kind == k }
}

func setup(t *testing.T, delay time.Duration) (*Manager, *recorder, *store.Store) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	rec := newRecorder()
	m := New(st, agent.NewRegistry(&fake.Provider{Delay: delay}), rec.sink, nil)
	t.Cleanup(m.CloseAll)
	return m, rec, st
}

func TestSendStreamsAndPersists(t *testing.T) {
	ctx := context.Background()
	m, rec, st := setup(t, 0)

	th, err := m.Create(ctx, NewThread{ProviderID: "fake", Cwd: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := m.Send(ctx, th.ID, "hello there"); err != nil {
		t.Fatal(err)
	}
	done := rec.waitFor(t, kind(agent.EventTurnCompleted))
	if done.Turn.Status != agent.TurnCompleted {
		t.Fatalf("turn status = %s", done.Turn.Status)
	}

	// Sequence numbers are strictly increasing and stamped with the thread.
	rec.mu.Lock()
	for i, e := range rec.events {
		if e.ThreadID != th.ID || e.Seq != int64(i+1) {
			t.Fatalf("event %d: thread=%q seq=%d", i, e.ThreadID, e.Seq)
		}
	}
	rec.mu.Unlock()

	// The provider session id was saved for resume, and the title was set.
	got, err := st.GetThread(ctx, th.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.ProviderSessionID == "" {
		t.Error("provider session id not saved")
	}
	if got.Title != "hello there" {
		t.Errorf("title = %q", got.Title)
	}

	// Deltas are streamed but not persisted; completed items are.
	stored, err := m.Events(ctx, th.ID)
	if err != nil {
		t.Fatal(err)
	}
	var user, assistant int
	for _, e := range stored {
		if e.Kind == agent.EventItemDelta {
			t.Fatal("delta was persisted")
		}
		if e.Kind == agent.EventItemCompleted && e.Item.Kind == agent.ItemMessage {
			if e.Item.Role == agent.RoleUser {
				user++
			} else {
				assistant++
			}
		}
	}
	if user != 1 || assistant != 1 {
		t.Fatalf("stored messages: user=%d assistant=%d", user, assistant)
	}
}

func TestApprovalAllowAndDeny(t *testing.T) {
	for _, tc := range []struct {
		decision agent.DecisionKind
		want     agent.ItemStatus
	}{
		{agent.DecisionAllow, agent.StatusCompleted},
		{agent.DecisionDeny, agent.StatusDeclined},
	} {
		t.Run(string(tc.decision), func(t *testing.T) {
			ctx := context.Background()
			m, rec, _ := setup(t, 0)
			th, _ := m.Create(ctx, NewThread{ProviderID: "fake"})
			if err := m.Send(ctx, th.ID, "please run the tests"); err != nil {
				t.Fatal(err)
			}
			req := rec.waitFor(t, kind(agent.EventApprovalRequested))
			if req.Approval.Tool.Kind != agent.ToolCommand {
				t.Fatalf("tool kind = %s", req.Approval.Tool.Kind)
			}
			if err := m.RespondApproval(ctx, th.ID, req.Approval.ID, agent.Decision{Kind: tc.decision}); err != nil {
				t.Fatal(err)
			}
			tool := rec.waitFor(t, func(e agent.Event) bool {
				return e.Kind == agent.EventItemCompleted && e.Item.Kind == agent.ItemToolCall
			})
			if tool.Item.Status != tc.want {
				t.Fatalf("tool status = %s, want %s", tool.Item.Status, tc.want)
			}
			rec.waitFor(t, kind(agent.EventTurnCompleted))

			// Answering twice is rejected.
			if err := m.RespondApproval(ctx, th.ID, req.Approval.ID, agent.Decision{Kind: tc.decision}); err == nil {
				t.Fatal("second answer accepted")
			}
		})
	}
}

func TestInterrupt(t *testing.T) {
	ctx := context.Background()
	m, rec, _ := setup(t, 20*time.Millisecond)
	th, _ := m.Create(ctx, NewThread{ProviderID: "fake"})
	if err := m.Send(ctx, th.ID, "tell me a long story"); err != nil {
		t.Fatal(err)
	}
	rec.waitFor(t, kind(agent.EventItemDelta))
	if err := m.Interrupt(ctx, th.ID); err != nil {
		t.Fatal(err)
	}
	done := rec.waitFor(t, kind(agent.EventTurnCompleted))
	if done.Turn.Status != agent.TurnInterrupted {
		t.Fatalf("turn status = %s", done.Turn.Status)
	}
}

func TestResumeContinuesSequence(t *testing.T) {
	ctx := context.Background()
	m, rec, st := setup(t, 0)
	th, _ := m.Create(ctx, NewThread{ProviderID: "fake"})
	_ = m.Send(ctx, th.ID, "first")
	rec.waitFor(t, kind(agent.EventTurnCompleted))
	before, _ := st.GetThread(ctx, th.ID)
	maxBefore, _ := st.MaxSeq(ctx, th.ID)

	// Simulate an app restart: drop the live session, then send again.
	if err := m.Close(th.ID); err != nil {
		t.Fatal(err)
	}
	_ = m.Send(ctx, th.ID, "second")
	started := rec.waitFor(t, func(e agent.Event) bool {
		return e.Kind == agent.EventSessionStarted && e.Seq > maxBefore
	})
	if started.Session.ProviderSessionID != before.ProviderSessionID {
		t.Fatalf("resumed session %q, want %q", started.Session.ProviderSessionID, before.ProviderSessionID)
	}
}

func TestUnknownProvider(t *testing.T) {
	m, _, _ := setup(t, 0)
	if _, err := m.Create(context.Background(), NewThread{ProviderID: "nope"}); err == nil {
		t.Fatal("expected error")
	}
}
