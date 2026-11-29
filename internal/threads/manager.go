// Package threads connects providers, storage and the UI.
//
// The Manager owns one provider session per open thread. It stamps every
// event a provider emits with the thread id, a sequence number and a time,
// persists it (except streaming deltas), and forwards it to the UI sink.
package threads

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/store"
	"github.com/ramezj/lou/internal/worktree"
)

// Sink receives every event as JSON, ready to forward to the UI.
// It is called synchronously and in order for each thread.
type Sink func(threadID string, event json.RawMessage)

// NewThread describes a thread to create.
type NewThread struct {
	ProviderID     string `json:"providerId"`
	Model          string `json:"model"`
	PermissionMode string `json:"permissionMode"`
	Effort         string `json:"effort"`
	Cwd            string `json:"cwd"`
	Title          string `json:"title"`
	// Worktree runs the thread in a new git worktree of Cwd's repository,
	// on a new branch, instead of in Cwd itself.
	Worktree bool `json:"worktree"`
	// WorktreeFrom is text to name the worktree's branch after, usually the
	// first message. BranchPrefix starts the branch name, e.g. "lou/".
	WorktreeFrom string `json:"worktreeFrom"`
	BranchPrefix string `json:"branchPrefix"`
}

// Manager manages threads and their live sessions.
type Manager struct {
	// WorktreeRoot is where worktree threads are created; empty means
	// worktree.Root().
	WorktreeRoot string

	store     *store.Store
	providers *agent.Registry
	sink      Sink
	log       *slog.Logger

	mu   sync.Mutex
	live map[string]*liveThread
}

type liveThread struct {
	mu      sync.Mutex // serializes stamping + persisting + sinking
	seq     int64
	session agent.Session
	pending map[string]bool // open approval ids
	running bool            // a turn is in progress
}

// New returns a manager.
func New(st *store.Store, providers *agent.Registry, sink Sink, log *slog.Logger) *Manager {
	if log == nil {
		log = slog.Default()
	}
	return &Manager{store: st, providers: providers, sink: sink, log: log, live: map[string]*liveThread{}}
}

// Create stores a new thread. The provider session starts on first Send.
func (m *Manager) Create(ctx context.Context, nt NewThread) (store.Thread, error) {
	if _, err := m.providers.Get(nt.ProviderID); err != nil {
		return store.Thread{}, err
	}
	now := time.Now()
	title := strings.TrimSpace(nt.Title)
	if title == "" {
		title = "New thread"
	}
	t := store.Thread{
		ID: uuid.NewString(), Title: title, ProviderID: nt.ProviderID, Model: nt.Model,
		PermissionMode: nt.PermissionMode, Effort: nt.Effort, Cwd: nt.Cwd, CreatedAt: now, UpdatedAt: now,
	}
	if nt.Worktree {
		// A short piece of the id keeps names unique when prompts repeat.
		name := worktree.Name(nt.WorktreeFrom) + "-" + t.ID[:4]
		root := m.WorktreeRoot
		if root == "" {
			root = worktree.Root()
		}
		w, err := worktree.Create(ctx, nt.Cwd, root, nt.BranchPrefix, name)
		if err != nil {
			return store.Thread{}, fmt.Errorf("create worktree: %w", err)
		}
		t.Cwd = w.Path
	}
	return t, m.store.CreateThread(ctx, t)
}

// Send sends a user message, starting (or resuming) the session if needed.
func (m *Manager) Send(ctx context.Context, threadID, text string) error {
	text = strings.TrimSpace(text)
	if text == "" {
		return errors.New("empty message")
	}
	t, err := m.store.GetThread(ctx, threadID)
	if err != nil {
		return err
	}
	lt, err := m.ensureSession(ctx, t)
	if err != nil {
		return err
	}
	// The first message names the thread.
	if t.Title == "New thread" {
		title := text
		if r := []rune(title); len(r) > 60 {
			title = string(r[:60]) + "…"
		}
		_ = m.store.RenameThread(ctx, threadID, title)
	}
	// The user's message is recorded by lou itself, so it looks the same for
	// every provider.
	m.record(threadID, lt, agent.Event{Kind: agent.EventItemCompleted, Item: &agent.Item{
		ID: uuid.NewString(), Kind: agent.ItemMessage, Role: agent.RoleUser, Status: agent.StatusCompleted, Text: text,
	}})
	return lt.session.Send(ctx, agent.Input{Text: text})
}

// ErrTurnRunning is returned when a change must wait for the turn to end.
var ErrTurnRunning = errors.New("wait for the current turn to finish")

// UpdateSettings changes a thread's model, permission mode and reasoning
// effort. The live
// session (if any) is closed, so the next message starts a new one with the
// new settings, resuming the same provider session so context is kept.
func (m *Manager) UpdateSettings(ctx context.Context, threadID, model, permissionMode, effort string) error {
	if lt := m.get(threadID); lt != nil {
		lt.mu.Lock()
		running := lt.running
		lt.mu.Unlock()
		if running {
			return ErrTurnRunning
		}
	}
	if err := m.store.UpdateThreadSettings(ctx, threadID, model, permissionMode, effort); err != nil {
		return err
	}
	return m.Close(threadID)
}

// RespondApproval answers a pending approval.
func (m *Manager) RespondApproval(ctx context.Context, threadID, approvalID string, d agent.Decision) error {
	lt := m.get(threadID)
	if lt == nil {
		return fmt.Errorf("thread %s is not running", threadID)
	}
	lt.mu.Lock()
	open := lt.pending[approvalID]
	lt.mu.Unlock()
	if !open {
		return fmt.Errorf("approval %s is not pending", approvalID)
	}
	return lt.session.RespondApproval(ctx, approvalID, d)
}

// Interrupt stops the running turn.
func (m *Manager) Interrupt(ctx context.Context, threadID string) error {
	lt := m.get(threadID)
	if lt == nil {
		return nil
	}
	return lt.session.Interrupt(ctx)
}

// Close ends a thread's live session (the thread itself is kept).
func (m *Manager) Close(threadID string) error {
	m.mu.Lock()
	lt := m.live[threadID]
	delete(m.live, threadID)
	m.mu.Unlock()
	if lt == nil {
		return nil
	}
	return lt.session.Close()
}

// Delete closes and removes a thread.
func (m *Manager) Delete(ctx context.Context, threadID string) error {
	_ = m.Close(threadID)
	return m.store.DeleteThread(ctx, threadID)
}

// CloseAll ends every live session. Call on shutdown.
func (m *Manager) CloseAll() {
	m.mu.Lock()
	ids := make([]string, 0, len(m.live))
	for id := range m.live {
		ids = append(ids, id)
	}
	m.mu.Unlock()
	for _, id := range ids {
		if err := m.Close(id); err != nil {
			m.log.Warn("close session", "thread", id, "err", err)
		}
	}
}

// Events returns a thread's persisted events, for rebuilding the UI.
func (m *Manager) Events(ctx context.Context, threadID string) ([]agent.Event, error) {
	evs, err := m.store.Events(ctx, threadID)
	if err != nil {
		return nil, err
	}
	out := make([]agent.Event, 0, len(evs))
	for _, se := range evs {
		var e agent.Event
		if err := json.Unmarshal(se.Data, &e); err != nil {
			m.log.Warn("skip unreadable event", "thread", threadID, "seq", se.Seq, "err", err)
			continue
		}
		out = append(out, e)
	}
	return out, nil
}

func (m *Manager) get(threadID string) *liveThread {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.live[threadID]
}

func (m *Manager) ensureSession(ctx context.Context, t store.Thread) (*liveThread, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if lt := m.live[t.ID]; lt != nil {
		return lt, nil
	}
	p, err := m.providers.Get(t.ProviderID)
	if err != nil {
		return nil, err
	}
	seq, err := m.store.MaxSeq(ctx, t.ID)
	if err != nil {
		return nil, err
	}
	lt := &liveThread{seq: seq, pending: map[string]bool{}}
	opts := agent.SessionOptions{Cwd: t.Cwd, Model: t.Model, PermissionMode: t.PermissionMode, Effort: t.Effort, ResumeID: t.ProviderSessionID}
	// The session may emit (e.g. session.started) before StartSession
	// returns, so register the emitter against lt first.
	sess, err := p.StartSession(ctx, opts, func(e agent.Event) { m.record(t.ID, lt, e) })
	if err != nil {
		return nil, fmt.Errorf("start %s session: %w", t.ProviderID, err)
	}
	lt.session = sess
	m.live[t.ID] = lt
	return lt, nil
}

// record stamps, persists and forwards one event.
func (m *Manager) record(threadID string, lt *liveThread, e agent.Event) {
	lt.mu.Lock()
	defer lt.mu.Unlock()

	lt.seq++
	e.ThreadID, e.Seq, e.Time = threadID, lt.seq, time.Now()

	// Marshal immediately: this snapshots the payload, so providers may keep
	// mutating their own structs after emitting.
	data, err := json.Marshal(e)
	if err != nil {
		m.log.Error("marshal event", "thread", threadID, "kind", e.Kind, "err", err)
		return
	}

	ctx := context.Background()
	switch e.Kind {
	case agent.EventSessionStarted:
		if e.Session != nil {
			if err := m.store.SetProviderSession(ctx, threadID, e.Session.ProviderSessionID, e.Session.Model); err != nil {
				m.log.Error("save provider session", "thread", threadID, "err", err)
			}
		}
	case agent.EventTurnStarted:
		lt.running = true
	case agent.EventTurnCompleted:
		lt.running = false
	case agent.EventApprovalRequested:
		if e.Approval != nil {
			lt.pending[e.Approval.ID] = true
		}
	case agent.EventApprovalResolved:
		if e.Resolution != nil {
			delete(lt.pending, e.Resolution.ApprovalID)
		}
	}

	if e.Kind != agent.EventItemDelta {
		if err := m.store.AppendEvent(ctx, store.StoredEvent{ThreadID: threadID, Seq: e.Seq, Kind: string(e.Kind), Data: data}); err != nil {
			m.log.Error("persist event", "thread", threadID, "kind", e.Kind, "err", err)
		}
	}
	if m.sink != nil {
		m.sink(threadID, data)
	}

	// A fatal error means the session is dead. Forget it so the next Send
	// starts a fresh one, resuming the provider session. This runs in a
	// goroutine because record is called from the session's own reader, and
	// closing the session waits for that reader to finish.
	if e.Kind == agent.EventError && e.Error != nil && e.Error.Fatal {
		go m.drop(threadID, lt)
	}
}

// drop removes a dead session, if it is still the live one for the thread.
func (m *Manager) drop(threadID string, lt *liveThread) {
	m.mu.Lock()
	if m.live[threadID] != lt {
		m.mu.Unlock()
		return
	}
	delete(m.live, threadID)
	m.mu.Unlock()
	if lt.session != nil {
		if err := lt.session.Close(); err != nil {
			m.log.Warn("close dead session", "thread", threadID, "err", err)
		}
	}
}
