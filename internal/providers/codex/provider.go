// Package codex drives OpenAI's Codex CLI (`codex app-server`) as a lou
// provider.
//
// lou runs the codex binary the user installed and signed into, and speaks
// its app-server protocol (JSON-RPC over stdio). Codex handles
// authentication itself, so ChatGPT plans work and lou never sees
// credentials.
package codex

import (
	"context"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/cliproc"
	"github.com/ramezj/lou/internal/jsonrpc"
)

// Provider is the Codex provider.
type Provider struct {
	// Path overrides the codex binary. Empty means auto-detect.
	Path string
	// ExtraEnv is appended to the child environment (used by tests).
	ExtraEnv []string

	mu       sync.Mutex
	status   agent.Status
	statusAt time.Time
	models   []agent.Model
}

// New returns a Codex provider that finds codex automatically.
func New() *Provider { return &Provider{} }

// defaultModel means "don't pass a model; use Codex's configured one".
const defaultModel = "default"

// mode is one of lou's permission modes for Codex: an approval policy plus
// a sandbox.
type mode struct {
	agent.PermissionMode
	id       string
	approval string
	sandbox  string
}

var modes = []mode{
	{id: "auto", approval: "on-request", sandbox: "workspace-write", PermissionMode: agent.PermissionMode{
		Label: "Auto", Description: "Works freely in the folder, asks to go outside it",
	}},
	{id: "untrusted", approval: "untrusted", sandbox: "workspace-write", PermissionMode: agent.PermissionMode{
		Label: "Ask before commands", Description: "Asks before running anything that isn't read-only",
	}},
	{id: "read-only", approval: "on-request", sandbox: "read-only", PermissionMode: agent.PermissionMode{
		Label: "Read only", Description: "Reads and answers. Asks before changing anything",
	}},
	{id: "full-access", approval: "never", sandbox: "danger-full-access", PermissionMode: agent.PermissionMode{
		Label: "Full access", Description: "No sandbox and never asks. Use with care", Danger: true,
	}},
}

// modeFor returns the mode with the given id, or the first (Auto).
func modeFor(id string) mode {
	for _, m := range modes {
		if m.id == id {
			return m
		}
	}
	return modes[0]
}

func (p *Provider) Info() agent.ProviderInfo {
	return agent.ProviderInfo{
		ID:          "codex",
		Name:        "Codex",
		Kind:        agent.KindCLI,
		Description: "OpenAI's coding agent, using your own codex login (works with ChatGPT plans).",
	}
}

func (p *Provider) Capabilities() agent.Capabilities {
	pm := make([]agent.PermissionMode, len(modes))
	for i, m := range modes {
		pm[i] = m.PermissionMode
		pm[i].ID = m.id
	}
	return agent.Capabilities{Resume: true, Interrupt: true, Reasoning: true, PermissionModes: pm}
}

// Models asks Codex for its model list (once; it rarely changes). If that
// fails, only "Default" is offered.
func (p *Provider) Models(ctx context.Context) ([]agent.Model, error) {
	p.mu.Lock()
	cached := p.models
	p.mu.Unlock()
	if cached != nil {
		return cached, nil
	}
	list := []agent.Model{{ID: defaultModel, Name: "Default", Description: "Use your Codex default"}}
	bin, err := p.binary()
	if err != nil {
		return list, nil
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	res, err := listModels(ctx, bin, p.ExtraEnv)
	if err != nil {
		return list, nil
	}
	for _, m := range res.Data {
		if m.Hidden {
			continue
		}
		model := agent.Model{ID: m.ID, Name: m.DisplayName, Description: m.Description, DefaultEffort: m.DefaultReasoningEffort}
		for _, e := range m.SupportedReasoningEfforts {
			model.Efforts = append(model.Efforts, agent.Effort{ID: e.ReasoningEffort, Label: effortLabel(e.ReasoningEffort), Description: e.Description})
		}
		list = append(list, model)
		if m.IsDefault {
			// "Default" means this model, so it reasons the same way.
			list[0].Efforts, list[0].DefaultEffort = model.Efforts, model.DefaultEffort
		}
	}
	p.mu.Lock()
	p.models = list
	p.mu.Unlock()
	return list, nil
}

// listModels runs a short-lived app-server just to call model/list.
func listModels(ctx context.Context, bin string, extraEnv []string) (*modelListResponse, error) {
	cmd := exec.Command(bin, "app-server")
	cmd.Env = append(os.Environ(), extraEnv...)
	cliproc.Configure(cmd)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	cmd.Stderr = cliproc.NewTail(4 * 1024)
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	conn := jsonrpc.New(stdin, "", jsonrpc.Handler{})
	done := make(chan struct{})
	go func() { _ = conn.Run(stdout); close(done) }()
	defer func() {
		_ = stdin.Close()
		select {
		case <-done:
		case <-time.After(2 * time.Second):
			_ = cliproc.KillTree(cmd)
			<-done
		}
		_ = cmd.Wait()
	}()

	if err := initialize(ctx, conn); err != nil {
		return nil, err
	}
	var res modelListResponse
	if err := conn.Call(ctx, "model/list", map[string]any{}, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

// binary finds the codex executable. The desktop installer's copy is
// preferred over npm shims that may come earlier on PATH on Windows.
func (p *Provider) binary() (string, error) {
	if p.Path != "" {
		return p.Path, nil
	}
	var preferred []string
	if dir := os.Getenv("LOCALAPPDATA"); dir != "" {
		preferred = append(preferred, dir+`\Programs\OpenAI\Codex\bin\codex`)
	}
	return cliproc.Find("codex", "LOU_CODEX_PATH", preferred...)
}

// Detect reports whether codex is installed, caching the answer briefly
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
		return agent.Status{Message: err.Error() + ". Install it from https://developers.openai.com/codex"}
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, "--version")
	cliproc.Configure(cmd)
	out, err := cmd.Output()
	if err != nil {
		return agent.Status{Message: "codex --version failed: " + err.Error()}
	}
	// e.g. "codex-cli 0.170.0"
	f := strings.Fields(string(out))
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
	return startSession(bin, p.ExtraEnv, opts, emit)
}

// effortLabel names a Codex reasoning effort for menus: "xhigh" reads as
// "Extra high"; others are capitalised.
func effortLabel(id string) string {
	switch id {
	case "xhigh":
		return "Extra high"
	case "":
		return ""
	}
	return strings.ToUpper(id[:1]) + id[1:]
}

// Forget drops the cached status and model list so both are read again.
func (p *Provider) Forget() {
	p.mu.Lock()
	p.statusAt, p.models = time.Time{}, nil
	p.mu.Unlock()
}
