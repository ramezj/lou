// Package claudecode drives the Claude Code CLI (`claude`) as a lou provider.
//
// lou runs the claude binary the user installed and signed into, and speaks
// its stream-json protocol over stdio. Claude Code handles authentication
// itself, so Pro/Max subscriptions work and lou never sees credentials.
package claudecode

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/ramezj/lou/internal/agent"
)

// Provider is the Claude Code provider.
type Provider struct {
	// Path overrides the claude binary. Empty means auto-detect.
	Path string
	// ExtraEnv is appended to the child environment (used by tests).
	ExtraEnv []string

	mu       sync.Mutex
	status   agent.Status
	statusAt time.Time
}

// New returns a Claude Code provider that finds claude automatically.
func New() *Provider { return &Provider{} }

func (p *Provider) Info() agent.ProviderInfo {
	return agent.ProviderInfo{
		ID:          "claude-code",
		Name:        "Claude Code",
		Kind:        agent.KindCLI,
		Description: "Anthropic's coding agent, using your own claude login (works with Pro and Max).",
	}
}

func (p *Provider) Capabilities() agent.Capabilities {
	return agent.Capabilities{
		Resume:    true,
		Interrupt: true,
		Reasoning: true,
		PermissionModes: []agent.PermissionMode{
			{ID: "default", Label: "Ask before edits", Description: "Asks before running commands or changing files"},
			{ID: "acceptEdits", Label: "Accept edits", Description: "Edits files freely, asks before commands"},
			{ID: "plan", Label: "Plan only", Description: "Read-only. Proposes a plan first"},
			{ID: "bypassPermissions", Label: "Bypass permissions", Description: "Never asks. Use with care"},
		},
	}
}

func (p *Provider) Models(context.Context) ([]agent.Model, error) {
	// Aliases always resolve to the latest model of each family.
	return []agent.Model{
		{ID: defaultModel, Name: "Default", Description: "Let Claude Code choose"},
		{ID: "opus", Name: "Opus", Description: "Most capable, for hard problems"},
		{ID: "sonnet", Name: "Sonnet", Description: "Fast and capable"},
		{ID: "haiku", Name: "Haiku", Description: "Fastest, for quick edits"},
	}, nil
}

// binary finds the claude executable.
//
// The native installer puts it in ~/.local/bin, which is preferred over npm
// or pnpm .cmd shims that may come earlier on PATH on Windows.
func (p *Provider) binary() (string, error) {
	if p.Path != "" {
		return p.Path, nil
	}
	if env := os.Getenv("LOU_CLAUDE_PATH"); env != "" {
		return env, nil
	}
	if home, err := os.UserHomeDir(); err == nil {
		name := "claude"
		if runtime.GOOS == "windows" {
			name = "claude.exe"
		}
		native := filepath.Join(home, ".local", "bin", name)
		if fi, err := os.Stat(native); err == nil && !fi.IsDir() {
			return native, nil
		}
	}
	path, err := exec.LookPath("claude")
	if err != nil {
		return "", errors.New("claude is not installed")
	}
	return path, nil
}

// Detect reports whether claude is installed, caching the answer briefly
// because the UI asks often.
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
		return agent.Status{Message: err.Error() + ". Install it from https://claude.com/claude-code"}
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, "--version")
	configureProc(cmd)
	out, err := cmd.Output()
	if err != nil {
		return agent.Status{Message: "claude --version failed: " + err.Error()}
	}
	// e.g. "2.1.323 (Claude Code)"
	version, _, _ := strings.Cut(strings.TrimSpace(string(out)), " ")
	return agent.Status{Available: true, Version: version}
}

func (p *Provider) StartSession(_ context.Context, opts agent.SessionOptions, emit agent.Emit) (agent.Session, error) {
	bin, err := p.binary()
	if err != nil {
		return nil, err
	}
	return startSession(bin, p.ExtraEnv, opts, emit)
}
