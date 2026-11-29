// Package agenttest holds test helpers every provider adapter shares: an
// event sink to drive sessions with, and the invariants every canonical
// event stream must satisfy whichever agent produced it. Running each
// adapter's transcripts through CheckInvariants is what keeps them
// consistent under the one contract.
package agenttest

import (
	"sync"
	"testing"
	"time"

	"github.com/ramezj/lou/internal/agent"
)

// Sink collects the events a session emits.
type Sink struct {
	mu     sync.Mutex
	events []agent.Event
	ch     chan struct{}
}

// NewSink returns an empty sink.
func NewSink() *Sink { return &Sink{ch: make(chan struct{}, 4096)} }

// Emit is an agent.Emit.
func (s *Sink) Emit(e agent.Event) {
	s.mu.Lock()
	s.events = append(s.events, e)
	s.mu.Unlock()
	select {
	case s.ch <- struct{}{}:
	default:
	}
}

// Events returns a copy of everything emitted so far.
func (s *Sink) Events() []agent.Event {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]agent.Event(nil), s.events...)
}

// Mark returns the number of events seen so far, for WaitFrom.
func (s *Sink) Mark() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.events)
}

// WaitFor waits up to 10 seconds for a matching event.
func (s *Sink) WaitFor(t *testing.T, pred func(agent.Event) bool) agent.Event {
	t.Helper()
	return s.WaitFrom(t, 0, 10*time.Second, pred)
}

// WaitFrom waits for a matching event at or after index from.
func (s *Sink) WaitFrom(t *testing.T, from int, timeout time.Duration, pred func(agent.Event) bool) agent.Event {
	t.Helper()
	deadline := time.After(timeout)
	seen := from
	for {
		s.mu.Lock()
		for ; seen < len(s.events); seen++ {
			if pred(s.events[seen]) {
				e := s.events[seen]
				s.mu.Unlock()
				return e
			}
		}
		s.mu.Unlock()
		select {
		case <-s.ch:
		case <-time.After(100 * time.Millisecond):
		case <-deadline:
			t.Fatal("timed out waiting for event")
		}
	}
}

// Of matches events of one kind.
func Of(k agent.EventKind) func(agent.Event) bool {
	return func(e agent.Event) bool { return e.Kind == k }
}

// CompletedItems returns the completed items of one kind, in order.
func CompletedItems(events []agent.Event, kind agent.ItemKind) []agent.Item {
	var out []agent.Item
	for _, e := range events {
		if e.Kind == agent.EventItemCompleted && e.Item.Kind == kind {
			out = append(out, *e.Item)
		}
	}
	return out
}

// CheckInvariants holds for every transcript from every provider: items
// open before they close, deltas only touch open items, approvals are
// answered at most once, and turns are well nested with nothing left open.
func CheckInvariants(t *testing.T, events []agent.Event) {
	t.Helper()
	open := map[string]bool{}
	approvals := map[string]bool{}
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
			if e.Turn == nil {
				t.Errorf("event %d: turn.completed without a result", i)
			}
			inTurn = false
		case agent.EventItemStarted:
			if e.Item == nil || e.Item.ID != e.ItemID {
				t.Errorf("event %d: item.started must carry its item", i)
			}
			open[e.ItemID] = true
		case agent.EventItemDelta:
			if !open[e.ItemID] {
				t.Errorf("event %d: delta for item %s that isn't open", i, e.ItemID)
			}
		case agent.EventItemCompleted:
			if !open[e.ItemID] {
				t.Errorf("event %d: completed item %s that never started", i, e.ItemID)
			}
			if e.Item == nil || e.Item.Status == agent.StatusInProgress {
				t.Errorf("event %d: completed item %s must have a final status", i, e.ItemID)
			}
			delete(open, e.ItemID)
		case agent.EventApprovalRequested:
			approvals[e.Approval.ID] = true
		case agent.EventApprovalResolved:
			if !approvals[e.Resolution.ApprovalID] {
				t.Errorf("event %d: resolved approval %s that isn't pending", i, e.Resolution.ApprovalID)
			}
			delete(approvals, e.Resolution.ApprovalID)
		}
		if e.Kind != agent.EventSessionStarted && e.Kind != agent.EventError && !inTurn && e.Kind != agent.EventTurnCompleted {
			t.Errorf("event %d (%s) outside a turn", i, e.Kind)
		}
	}
	if inTurn {
		t.Error("transcript ended mid-turn")
	}
}
