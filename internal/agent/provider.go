package agent

import (
	"context"
	"fmt"
	"sort"
	"sync"
)

// ProviderKind describes how a provider runs the agent loop.
type ProviderKind string

const (
	// KindCLI: a vendor agent CLI (Claude Code, Codex) driven over stdio.
	// Authentication is the CLI's own, so subscriptions work.
	KindCLI ProviderKind = "cli"
	// KindAPI: lou's built-in agent talking to a model API with a key.
	KindAPI ProviderKind = "api"
	// KindACP: an agent speaking the Agent Client Protocol.
	KindACP ProviderKind = "acp"
	// KindDev: development-only providers (the fake provider).
	KindDev ProviderKind = "dev"
)

// ProviderInfo identifies a provider.
type ProviderInfo struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	Kind        ProviderKind `json:"kind"`
	Description string       `json:"description,omitempty"`
}

// Status reports whether a provider is usable on this machine.
type Status struct {
	Available bool   `json:"available"`
	Version   string `json:"version,omitempty"`
	// Message explains what's missing, e.g. "claude is not installed".
	Message string `json:"message,omitempty"`
}

// Model is a model a provider can run.
type Model struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	// Efforts are the reasoning levels the model accepts, lowest first.
	// Empty means the model doesn't reason, or lou can't control it.
	Efforts []Effort `json:"efforts,omitempty"`
	// DefaultEffort is the Efforts entry the agent uses when none is set.
	DefaultEffort string `json:"defaultEffort,omitempty"`
}

// Effort is one reasoning level, e.g. "low" or "high". Each agent names
// its own levels, so the UI shows whatever the model offers.
type Effort struct {
	ID          string `json:"id"`
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
}

// PermissionMode is a provider-specific approval policy, e.g. "plan" or
// "acceptEdits".
type PermissionMode struct {
	ID          string `json:"id"`
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
	// Danger marks modes that let the agent act without asking (the UI sets
	// them apart and tints them red).
	Danger bool `json:"danger,omitempty"`
}

// Capabilities tells the UI which controls to show for a provider.
type Capabilities struct {
	Resume          bool             `json:"resume"`
	Interrupt       bool             `json:"interrupt"`
	Images          bool             `json:"images"`
	Reasoning       bool             `json:"reasoning"`
	PermissionModes []PermissionMode `json:"permissionModes"`
}

// SessionOptions configures a new provider session.
type SessionOptions struct {
	// Cwd is the project directory the agent works in.
	Cwd   string
	Model string
	// PermissionMode is one of the provider's PermissionModes, or empty.
	PermissionMode string
	// Effort is one of the model's Efforts, or empty for the agent's default.
	Effort string
	// ResumeID is a ProviderSessionID from an earlier session, or empty.
	ResumeID string
}

// Input is a user message.
type Input struct {
	Text string `json:"text"`
}

// Emit delivers a canonical event from a session to the thread manager.
// It must be safe to call from any goroutine.
type Emit func(Event)

// Provider is a backend lou can chat with.
type Provider interface {
	Info() ProviderInfo
	Capabilities() Capabilities
	// Detect checks whether the provider is installed and ready.
	Detect(ctx context.Context) Status
	Models(ctx context.Context) ([]Model, error)
	// StartSession starts a session. Events are delivered through emit
	// until Close returns.
	StartSession(ctx context.Context, opts SessionOptions, emit Emit) (Session, error)
}

// Forgetter is implemented by providers that cache what Detect or Models
// found. Forget drops the cache so the next call checks again, e.g. after
// the user installs or signs in to an agent.
type Forgetter interface {
	Forget()
}

// Session is a live conversation with a provider.
//
// Send starts a turn and returns once the input is accepted; the turn's
// progress arrives as events. Only one turn runs at a time.
type Session interface {
	Send(ctx context.Context, in Input) error
	Interrupt(ctx context.Context) error
	RespondApproval(ctx context.Context, approvalID string, d Decision) error
	Close() error
}

// Registry holds the available providers.
type Registry struct {
	mu        sync.RWMutex
	providers map[string]Provider
}

// NewRegistry returns a registry containing the given providers.
func NewRegistry(ps ...Provider) *Registry {
	r := &Registry{providers: map[string]Provider{}}
	for _, p := range ps {
		r.Register(p)
	}
	return r
}

// Register adds or replaces a provider.
func (r *Registry) Register(p Provider) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.providers[p.Info().ID] = p
}

// Get returns the provider with the given id.
func (r *Registry) Get(id string) (Provider, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	p, ok := r.providers[id]
	if !ok {
		return nil, fmt.Errorf("unknown provider %q", id)
	}
	return p, nil
}

// List returns all providers sorted by name.
func (r *Registry) List() []Provider {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]Provider, 0, len(r.providers))
	for _, p := range r.providers {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Info().Name < out[j].Info().Name })
	return out
}
