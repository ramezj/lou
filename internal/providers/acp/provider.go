// Package acp drives any agent that speaks the Agent Client Protocol
// (https://agentclientprotocol.com) as a lou provider: JSON-RPC over the
// agent's stdio. Google's Gemini CLI (`gemini --acp`) and Antigravity CLI
// (`agy acp`) are configured here; others need only a Config.
//
// lou runs the binary the user installed and signed into, so the agent's
// own login is used and lou never sees credentials.
package acp

import (
	"context"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/cliproc"
)

// Config describes one ACP agent.
type Config struct {
	ID          string
	Name        string
	Description string
	// Command is the binary to find on PATH, and Args start it in ACP mode.
	Command string
	Args    []string
	// EnvVar, if set, names an environment variable that overrides the path.
	EnvVar string
	// Install says where to get the agent, for the "not installed" message.
	Install string
	// Env is appended to the child environment (used by tests).
	Env []string
	// Path overrides the binary (used by tests).
	Path string
}

// Gemini is Google's Gemini CLI.
func Gemini() *Provider {
	return New(Config{
		ID: "gemini", Name: "Gemini CLI", Command: "gemini", Args: []string{"--acp"}, EnvVar: "LOU_GEMINI_PATH",
		Description: "Google's Gemini CLI, using your own gemini login (Code Assist or an API key).",
		Install:     "npm install -g @google/gemini-cli",
	})
}

// Antigravity is Google's Antigravity CLI, which took over Google AI
// plans from Gemini CLI.
func Antigravity() *Provider {
	return New(Config{
		ID: "antigravity", Name: "Antigravity", Command: "agy", Args: []string{"acp"}, EnvVar: "LOU_AGY_PATH",
		Description: "Google's Antigravity CLI, using your own agy login (works with Google AI plans).",
		Install:     "https://antigravity.google",
	})
}

// Provider is an ACP agent.
type Provider struct {
	cfg Config

	mu       sync.Mutex
	status   agent.Status
	statusAt time.Time
	// modes are the permission modes the agent advertised in its last
	// session. ACP agents name their own modes, so lou learns them.
	modes []agent.PermissionMode
}

// New returns a provider for the configured ACP agent.
func New(cfg Config) *Provider { return &Provider{cfg: cfg} }

func (p *Provider) Info() agent.ProviderInfo {
	return agent.ProviderInfo{ID: p.cfg.ID, Name: p.cfg.Name, Kind: agent.KindACP, Description: p.cfg.Description}
}

func (p *Provider) Capabilities() agent.Capabilities {
	p.mu.Lock()
	defer p.mu.Unlock()
	return agent.Capabilities{Resume: true, Interrupt: true, Reasoning: true, PermissionModes: append([]agent.PermissionMode(nil), p.modes...)}
}

// Models offers only the agent's default: ACP has no standard way to list
// models yet.
func (p *Provider) Models(context.Context) ([]agent.Model, error) {
	return []agent.Model{{ID: "default", Name: "Default", Description: "Use " + p.cfg.Name + "'s default"}}, nil
}

func (p *Provider) binary() (string, error) {
	if p.cfg.Path != "" {
		return p.cfg.Path, nil
	}
	return cliproc.Find(p.cfg.Command, p.cfg.EnvVar)
}

// Detect reports whether the agent is installed, caching the answer
// briefly because the UI asks often.
func (p *Provider) Detect(ctx context.Context) agent.Status {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.statusAt.IsZero() && time.Since(p.statusAt) < 30*time.Second {
		return p.status
	}
	p.status, p.statusAt = p.detect(ctx), time.Now()
	return p.status
}

func (p *Provider) detect(ctx context.Context) agent.Status {
	bin, err := p.binary()
	if err != nil {
		return agent.Status{Message: err.Error() + ". Install it with " + p.cfg.Install}
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, "--version")
	cliproc.Configure(cmd)
	out, err := cmd.Output()
	if err != nil {
		return agent.Status{Message: p.cfg.Command + " --version failed: " + err.Error()}
	}
	line, _, _ := strings.Cut(strings.TrimSpace(string(out)), "\n")
	f := strings.Fields(line)
	version := ""
	if len(f) > 0 {
		version = f[len(f)-1]
	}
	return agent.Status{Available: true, Version: version}
}

func (p *Provider) StartSession(_ context.Context, opts agent.SessionOptions, emit agent.Emit) (agent.Session, error) {
	bin, err := p.binary()
	if err != nil {
		return nil, err
	}
	return startSession(p.cfg, bin, opts, emit, func(modes []agent.PermissionMode) {
		p.mu.Lock()
		p.modes = modes
		p.mu.Unlock()
	})
}

// Forget drops the cached status so the next Detect checks again.
func (p *Provider) Forget() {
	p.mu.Lock()
	p.statusAt = time.Time{}
	p.mu.Unlock()
}
