package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	goruntime "runtime"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/gitinfo"
	"github.com/ramezj/lou/internal/providers/acp"
	"github.com/ramezj/lou/internal/providers/claudecode"
	"github.com/ramezj/lou/internal/providers/codex"
	"github.com/ramezj/lou/internal/providers/fake"
	"github.com/ramezj/lou/internal/store"
	"github.com/ramezj/lou/internal/threads"
	"github.com/ramezj/lou/internal/worktree"
)

// ThreadEventName is the Wails event every canonical event is emitted on.
const ThreadEventName = "thread:event"

// App is the surface the frontend talks to. Methods on it are bound to
// JavaScript; keep them thin and push logic into internal packages.
type App struct {
	ctx       context.Context
	log       *slog.Logger
	store     *store.Store
	providers *agent.Registry
	threads   *threads.Manager
	dbPath    string
}

// DataInfo describes lou's local data for the settings page.
type DataInfo struct {
	Path    string `json:"path"`
	Bytes   int64  `json:"bytes"`
	Threads int    `json:"threads"`
}

// ProviderView is a provider as shown in the UI.
type ProviderView struct {
	Info         agent.ProviderInfo `json:"info"`
	Status       agent.Status       `json:"status"`
	Capabilities agent.Capabilities `json:"capabilities"`
	Models       []agent.Model      `json:"models"`
}

func NewApp() *App {
	return &App{
		log:       slog.New(slog.NewTextHandler(os.Stderr, nil)),
		providers: agent.NewRegistry(claudecode.New(), codex.New(), acp.Gemini(), acp.Antigravity(), fake.New()),
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	path, err := dataPath()
	if err != nil {
		a.log.Error("data dir", "err", err)
		runtime.Quit(ctx)
		return
	}
	st, err := store.Open(path)
	if err != nil {
		a.log.Error("open store", "path", path, "err", err)
		runtime.Quit(ctx)
		return
	}
	a.store, a.dbPath = st, path
	a.threads = threads.New(st, a.providers, func(_ string, ev json.RawMessage) {
		runtime.EventsEmit(ctx, ThreadEventName, ev)
	}, a.log)
	a.log.Info("lou started", "db", path)
}

func (a *App) shutdown(context.Context) {
	if a.threads != nil {
		a.threads.CloseAll()
	}
	if a.store != nil {
		_ = a.store.Close()
	}
}

// dataPath returns lou's database path, e.g. %AppData%\lou\lou.db.
func dataPath() (string, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	dir = filepath.Join(dir, "lou")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	return filepath.Join(dir, "lou.db"), nil
}

// ListProviders returns every provider with its status, capabilities and models.
func (a *App) ListProviders() []ProviderView {
	out := []ProviderView{}
	for _, p := range a.providers.List() {
		v := ProviderView{Info: p.Info(), Capabilities: p.Capabilities(), Status: p.Detect(a.ctx), Models: []agent.Model{}}
		if v.Status.Available {
			if ms, err := p.Models(a.ctx); err == nil {
				v.Models = ms
			}
		}
		out = append(out, v)
	}
	return out
}

// RefreshProviders checks every agent again, ignoring cached results, and
// returns them like ListProviders.
func (a *App) RefreshProviders() []ProviderView {
	for _, p := range a.providers.List() {
		if f, ok := p.(agent.Forgetter); ok {
			f.Forget()
		}
	}
	return a.ListProviders()
}

// ListThreads returns all threads, most recent first.
func (a *App) ListThreads() ([]store.Thread, error) {
	return a.store.ListThreads(a.ctx)
}

// CreateThread creates a thread.
func (a *App) CreateThread(nt threads.NewThread) (store.Thread, error) {
	return a.threads.Create(a.ctx, nt)
}

// DeleteThread deletes a thread and its history.
func (a *App) DeleteThread(threadID string) error {
	return a.threads.Delete(a.ctx, threadID)
}

// ThreadEvents returns a thread's stored events to rebuild its view.
func (a *App) ThreadEvents(threadID string) ([]agent.Event, error) {
	return a.threads.Events(a.ctx, threadID)
}

// SendMessage sends a user message to a thread.
func (a *App) SendMessage(threadID, text string) error {
	return a.threads.Send(a.ctx, threadID, text)
}

// RespondApproval answers a pending approval request.
func (a *App) RespondApproval(threadID, approvalID string, decision agent.Decision) error {
	return a.threads.RespondApproval(a.ctx, threadID, approvalID, decision)
}

// UpdateThreadSettings changes a thread's model, permission mode and
// reasoning effort. It takes effect from the next message.
func (a *App) UpdateThreadSettings(threadID, model, permissionMode, effort string) error {
	return a.threads.UpdateSettings(a.ctx, threadID, model, permissionMode, effort)
}

// Interrupt stops a thread's running turn.
func (a *App) Interrupt(threadID string) error {
	return a.threads.Interrupt(a.ctx, threadID)
}

// GitInfo reports the branch of dir and whether it is a git worktree, for
// the composer's footer. A folder outside git gives the zero value.
func (a *App) GitInfo(dir string) gitinfo.Info {
	return gitinfo.Read(a.ctx, dir)
}

// DataInfo reports where lou keeps its database, how big it is (with its
// write-ahead log) and how many threads it holds.
func (a *App) DataInfo() (DataInfo, error) {
	info := DataInfo{Path: a.dbPath}
	for _, suffix := range []string{"", "-wal", "-shm"} {
		if st, err := os.Stat(a.dbPath + suffix); err == nil {
			info.Bytes += st.Size()
		}
	}
	list, err := a.store.ListThreads(a.ctx)
	info.Threads = len(list)
	return info, err
}

// OpenDataFolder shows the folder holding lou's database in the system's
// file manager.
func (a *App) OpenDataFolder() error {
	dir := filepath.Dir(a.dbPath)
	var cmd *exec.Cmd
	switch goruntime.GOOS {
	case "windows":
		cmd = exec.Command("explorer", dir)
	case "darwin":
		cmd = exec.Command("open", dir)
	default:
		cmd = exec.Command("xdg-open", dir)
	}
	// Explorer exits 1 even when it opens the folder, so only a failure to
	// start counts.
	return cmd.Start()
}

// DeleteAllThreads deletes every thread and its history, stopping any
// running sessions first.
func (a *App) DeleteAllThreads() error {
	list, err := a.store.ListThreads(a.ctx)
	if err != nil {
		return err
	}
	for _, t := range list {
		if err := a.threads.Delete(a.ctx, t.ID); err != nil {
			return fmt.Errorf("delete %q: %w", t.Title, err)
		}
	}
	return nil
}

// Worktrees lists the git worktrees of the repository containing dir, main
// checkout first. A folder outside git has none.
func (a *App) Worktrees(dir string) []worktree.Worktree {
	list, err := worktree.List(a.ctx, dir)
	if err != nil {
		return []worktree.Worktree{}
	}
	return list
}

// WorktreeRoot is the folder new worktrees are created in.
func (a *App) WorktreeRoot() string { return worktree.Root() }

// PickDirectory opens a native folder picker. Returns "" if cancelled.
func (a *App) PickDirectory() (string, error) {
	dir, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: "Choose a project folder"})
	if err != nil {
		return "", fmt.Errorf("folder picker: %w", err)
	}
	return dir, nil
}
