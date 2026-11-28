// Package fake is a scripted provider for developing and testing lou without
// a real agent or account. It streams a reply word by word, and when the
// message mentions "run" or "edit" it asks for approval before a fake tool
// call, so every part of the UI can be exercised.
package fake

import (
	"context"
	"errors"
	"fmt"
	"math/rand"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/ramezj/lou/internal/agent"
)

// Provider is the fake provider.
type Provider struct {
	// Delay between streamed words. Zero means no delay (useful in tests).
	Delay time.Duration
}

// New returns a fake provider with a realistic streaming delay.
func New() *Provider { return &Provider{Delay: 25 * time.Millisecond} }

func (p *Provider) Info() agent.ProviderInfo {
	return agent.ProviderInfo{
		ID:          "fake",
		Name:        "Fake (dev)",
		Kind:        agent.KindDev,
		Description: "Scripted provider for UI development. No account needed.",
	}
}

func (p *Provider) Capabilities() agent.Capabilities {
	return agent.Capabilities{
		Resume:    true,
		Interrupt: true,
		Reasoning: true,
		PermissionModes: []agent.PermissionMode{
			{ID: "default", Label: "Ask before tools"},
			{ID: "bypass", Label: "Never ask"},
		},
	}
}

func (p *Provider) Detect(context.Context) agent.Status {
	return agent.Status{Available: true, Version: "dev"}
}

func (p *Provider) Models(context.Context) ([]agent.Model, error) {
	return []agent.Model{
		{ID: "fake-fast", Name: "Fake Fast"},
		{ID: "fake-smart", Name: "Fake Smart"},
	}, nil
}

func (p *Provider) StartSession(_ context.Context, opts agent.SessionOptions, emit agent.Emit) (agent.Session, error) {
	id := opts.ResumeID
	if id == "" {
		id = "fake-" + uuid.NewString()
	}
	model := opts.Model
	if model == "" {
		model = "fake-fast"
	}
	s := &session{p: p, emit: emit, opts: opts, approvals: map[string]chan agent.Decision{}}
	emit(agent.Event{Kind: agent.EventSessionStarted, Session: &agent.SessionInfo{
		ProviderSessionID: id, Model: model, Cwd: opts.Cwd, PermissionMode: opts.PermissionMode,
	}})
	return s, nil
}

type session struct {
	p    *Provider
	emit agent.Emit
	opts agent.SessionOptions

	mu        sync.Mutex
	cancel    context.CancelFunc
	running   bool
	closed    bool
	approvals map[string]chan agent.Decision
	wg        sync.WaitGroup
}

var errBusy = errors.New("a turn is already running")

func (s *session) Send(_ context.Context, in agent.Input) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return errors.New("session closed")
	}
	if s.running {
		return errBusy
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.cancel, s.running = cancel, true
	s.wg.Add(1)
	go s.runTurn(ctx, in)
	return nil
}

func (s *session) Interrupt(context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancel != nil {
		s.cancel()
	}
	return nil
}

func (s *session) RespondApproval(_ context.Context, id string, d agent.Decision) error {
	s.mu.Lock()
	ch, ok := s.approvals[id]
	delete(s.approvals, id)
	s.mu.Unlock()
	if !ok {
		return fmt.Errorf("no pending approval %q", id)
	}
	ch <- d
	return nil
}

func (s *session) Close() error {
	s.mu.Lock()
	s.closed = true
	if s.cancel != nil {
		s.cancel()
	}
	s.mu.Unlock()
	s.wg.Wait()
	return nil
}

func (s *session) runTurn(ctx context.Context, in agent.Input) {
	defer s.wg.Done()
	start := time.Now()
	turnID := uuid.NewString()
	ev := func(e agent.Event) { e.TurnID = turnID; s.emit(e) }
	finish := func(status agent.TurnStatus) {
		ev(agent.Event{Kind: agent.EventUsage, Usage: &agent.Usage{
			InputTokens: int64(len(in.Text) / 4), OutputTokens: 42,
		}})
		ev(agent.Event{Kind: agent.EventTurnCompleted, Turn: &agent.TurnResult{
			Status: status, DurationMs: time.Since(start).Milliseconds(),
		}})
		s.mu.Lock()
		s.running, s.cancel = false, nil
		s.mu.Unlock()
	}

	ev(agent.Event{Kind: agent.EventTurnStarted})

	if !s.stream(ctx, ev, agent.ItemReasoning, "The user said something. Let me think about how to respond.") {
		finish(agent.TurnInterrupted)
		return
	}

	lower := strings.ToLower(in.Text)
	if strings.Contains(lower, "run") || strings.Contains(lower, "edit") {
		ok, interrupted := s.toolCall(ctx, ev, lower)
		if interrupted {
			finish(agent.TurnInterrupted)
			return
		}
		reply := "Done. The fake tool ran successfully."
		if !ok {
			reply = "Okay, I won't do that."
		}
		if !s.stream(ctx, ev, agent.ItemMessage, reply) {
			finish(agent.TurnInterrupted)
			return
		}
		finish(agent.TurnCompleted)
		return
	}

	if strings.Contains(lower, "long") {
		// A long Markdown reply in bursty chunks, like real agents send.
		if !s.streamBursty(ctx, ev, longReply) {
			finish(agent.TurnInterrupted)
			return
		}
		finish(agent.TurnCompleted)
		return
	}

	reply := fmt.Sprintf("You said: **%s**. I'm the fake provider. Try asking me to *run tests*, *edit a file*, or write something *long*.", in.Text)
	if !s.stream(ctx, ev, agent.ItemMessage, reply) {
		finish(agent.TurnInterrupted)
		return
	}
	finish(agent.TurnCompleted)
}

// stream emits an item and streams its text word by word. It returns false
// if the turn was interrupted.
func (s *session) stream(ctx context.Context, ev agent.Emit, kind agent.ItemKind, text string) bool {
	id := uuid.NewString()
	item := agent.Item{ID: id, Kind: kind, Status: agent.StatusInProgress}
	if kind == agent.ItemMessage {
		item.Role = agent.RoleAssistant
	}
	ev(agent.Event{Kind: agent.EventItemStarted, ItemID: id, Item: &item})
	var sent strings.Builder
	for i, w := range strings.SplitAfter(text, " ") {
		if i > 0 && !s.sleep(ctx) {
			item.Text, item.Status = sent.String(), agent.StatusFailed
			ev(agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: &item})
			return false
		}
		sent.WriteString(w)
		ev(agent.Event{Kind: agent.EventItemDelta, ItemID: id, Delta: &agent.Delta{Field: agent.DeltaText, Text: w}})
	}
	item.Text, item.Status = text, agent.StatusCompleted
	ev(agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: &item})
	return true
}

// longReply exercises streaming Markdown: headings, lists, emphasis that
// opens before it closes, inline code and a fenced code block.
var longReply = "Here's a quick tour of how **lou** streams a longer reply, so you can see every kind of Markdown arrive in pieces.\n\n" +
	"## What happens on each message\n\n" +
	"1. The provider streams *deltas* as they arrive from the model.\n" +
	"2. lou batches them per animation frame, so a burst of tokens costs one render.\n" +
	"3. Streamdown heals unfinished Markdown, like a **bold phrase that hasn't closed yet**, while it streams.\n\n" +
	"Inline code such as `npm test` or `go test ./...` stays inline. A fenced block goes to the code block component:\n\n" +
	"```go\n" +
	"func (m *Manager) Send(ctx context.Context, threadID, text string) error {\n" +
	"\tlt, err := m.ensureSession(ctx, threadID)\n" +
	"\tif err != nil {\n" +
	"\t\treturn err\n" +
	"\t}\n" +
	"\treturn lt.session.Send(ctx, agent.Input{Text: text})\n" +
	"}\n" +
	"```\n\n" +
	"A few more things worth checking while this streams:\n\n" +
	"- Long paragraphs should wrap smoothly without the layout jumping around as new words land on the next line.\n" +
	"- The view should follow the stream while you're at the bottom, and stay put if you scroll up to read.\n" +
	"- When the reply finishes, nothing should flash or re-render.\n\n" +
	"That's the whole tour. Ask me to *run tests* to see a tool call and an approval prompt next."

// streamBursty streams an assistant message in uneven chunks (1-12 words,
// 20-140 ms apart), the way real models deliver tokens.
func (s *session) streamBursty(ctx context.Context, ev agent.Emit, text string) bool {
	id := uuid.NewString()
	item := agent.Item{ID: id, Kind: agent.ItemMessage, Role: agent.RoleAssistant, Status: agent.StatusInProgress}
	ev(agent.Event{Kind: agent.EventItemStarted, ItemID: id, Item: &item})
	words := strings.SplitAfter(text, " ")
	var sent strings.Builder
	for i := 0; i < len(words); {
		n := 1 + rand.Intn(12)
		if i+n > len(words) {
			n = len(words) - i
		}
		chunk := strings.Join(words[i:i+n], "")
		i += n
		if s.p.Delay > 0 && !s.sleepFor(ctx, time.Duration(20+rand.Intn(120))*time.Millisecond) {
			item.Text, item.Status = sent.String(), agent.StatusFailed
			ev(agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: &item})
			return false
		}
		sent.WriteString(chunk)
		ev(agent.Event{Kind: agent.EventItemDelta, ItemID: id, Delta: &agent.Delta{Field: agent.DeltaText, Text: chunk}})
	}
	item.Text, item.Status = text, agent.StatusCompleted
	ev(agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: &item})
	return true
}

func (s *session) sleepFor(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return true
	case <-ctx.Done():
		return false
	}
}

// toolCall runs a fake tool, asking for approval first unless bypassed.
func (s *session) toolCall(ctx context.Context, ev agent.Emit, lower string) (allowed, interrupted bool) {
	id := uuid.NewString()
	tool := agent.ToolCall{Kind: agent.ToolCommand, Name: "Bash", Title: "npm test", Command: "npm test",
		Input: map[string]any{"command": "npm test"}}
	if strings.Contains(lower, "edit") {
		tool = agent.ToolCall{Kind: agent.ToolFileChange, Name: "Edit", Title: "src/app.ts", Paths: []string{"src/app.ts"},
			Input: map[string]any{"file_path": "src/app.ts", "old_string": "const x = 1", "new_string": "const x = 2"}}
	}
	item := agent.Item{ID: id, Kind: agent.ItemToolCall, Status: agent.StatusInProgress, Tool: &tool}
	ev(agent.Event{Kind: agent.EventItemStarted, ItemID: id, Item: &item})

	if s.opts.PermissionMode != "bypass" {
		approvalID := uuid.NewString()
		ch := make(chan agent.Decision, 1)
		s.mu.Lock()
		s.approvals[approvalID] = ch
		s.mu.Unlock()
		ev(agent.Event{Kind: agent.EventApprovalRequested, ItemID: id, Approval: &agent.ApprovalRequest{
			ID: approvalID, ItemID: id, Tool: tool,
			Options: []agent.ApprovalOption{
				{Decision: agent.DecisionAllow, Label: "Allow once"},
				{Decision: agent.DecisionAllowSession, Label: "Allow for this session"},
				{Decision: agent.DecisionDeny, Label: "Deny"},
			},
		}})
		var d agent.Decision
		select {
		case d = <-ch:
		case <-ctx.Done():
			s.mu.Lock()
			delete(s.approvals, approvalID)
			s.mu.Unlock()
			item.Status = agent.StatusFailed
			ev(agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: &item})
			return false, true
		}
		ev(agent.Event{Kind: agent.EventApprovalResolved, ItemID: id, Resolution: &agent.ApprovalResolution{
			ApprovalID: approvalID, Decision: d,
		}})
		if d.Kind == agent.DecisionDeny {
			item.Status = agent.StatusDeclined
			ev(agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: &item})
			return false, false
		}
	}

	for _, line := range []string{"> running…\n", "✓ 12 tests passed\n"} {
		if !s.sleep(ctx) {
			item.Status = agent.StatusFailed
			ev(agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: &item})
			return false, true
		}
		tool.Output += line
		ev(agent.Event{Kind: agent.EventItemDelta, ItemID: id, Delta: &agent.Delta{Field: agent.DeltaOutput, Text: line}})
	}
	zero := 0
	if tool.Kind == agent.ToolCommand {
		tool.ExitCode = &zero
	}
	item.Status = agent.StatusCompleted
	ev(agent.Event{Kind: agent.EventItemCompleted, ItemID: id, Item: &item})
	return true, false
}

func (s *session) sleep(ctx context.Context) bool {
	if s.p.Delay == 0 {
		return ctx.Err() == nil
	}
	t := time.NewTimer(s.p.Delay)
	defer t.Stop()
	select {
	case <-t.C:
		return true
	case <-ctx.Done():
		return false
	}
}
