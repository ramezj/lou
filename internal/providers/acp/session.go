package acp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/ramezj/lou/internal/agent"
	"github.com/ramezj/lou/internal/cliproc"
	"github.com/ramezj/lou/internal/jsonrpc"
)

// session is one ACP agent process hosting one ACP session.
type session struct {
	cfg    Config
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stderr *cliproc.Tail
	conn   *jsonrpc.Conn
	emit   agent.Emit

	sessionID string

	mu      sync.Mutex // guards everything below and the translator
	tr      *translator
	running bool
	closing bool
	dead    bool

	done chan struct{} // closed when the reader goroutine exits
}

var (
	errBusy = errors.New("a turn is already running")
	errDead = errors.New("the agent process has exited")
)

const handshakeTimeout = 60 * time.Second

// codeAuthRequired is ACP's error for "sign in first".
const codeAuthRequired = -32000

func startSession(cfg Config, bin string, opts agent.SessionOptions, emit agent.Emit, onModes func([]agent.PermissionMode)) (*session, error) {
	cwd := opts.Cwd
	if cwd == "" {
		cwd, _ = os.UserHomeDir()
	}
	cmd := exec.Command(bin, cfg.Args...)
	cmd.Dir = cwd
	cmd.Env = append(os.Environ(), cfg.Env...)
	cliproc.Configure(cmd)

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	s := &session{cfg: cfg, cmd: cmd, stdin: stdin, stderr: cliproc.NewTail(8 * 1024), emit: emit, tr: newTranslator(cfg.Name), done: make(chan struct{})}
	cmd.Stderr = s.stderr
	s.conn = jsonrpc.New(stdin, "2.0", jsonrpc.Handler{Notify: s.onNotify, Request: s.onRequest})
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start %s: %w", cfg.Name, err)
	}
	go s.read(stdout)

	ctx, cancel := context.WithTimeout(context.Background(), handshakeTimeout)
	defer cancel()
	if err := s.handshake(ctx, cwd, opts, onModes); err != nil {
		_ = s.Close()
		var rpcErr *jsonrpc.Error
		if errors.As(err, &rpcErr) && rpcErr.Code == codeAuthRequired {
			return nil, fmt.Errorf("sign in to %s first: run %s once in a terminal", cfg.Name, cfg.Command)
		}
		if tail := strings.TrimSpace(s.stderr.String()); tail != "" {
			err = fmt.Errorf("%w: %s", err, tail)
		}
		return nil, fmt.Errorf("start %s: %w", cfg.Name, err)
	}
	return s, nil
}

// handshake initializes the connection and opens (or reopens) the session.
func (s *session) handshake(ctx context.Context, cwd string, opts agent.SessionOptions, onModes func([]agent.PermissionMode)) error {
	var init initializeResult
	if err := s.conn.Call(ctx, "initialize", initializeParams{
		ProtocolVersion: protocolVersion,
		ClientInfo:      implementation{Name: "lou", Title: "lou", Version: "0.1.0"},
	}, &init); err != nil {
		return fmt.Errorf("initialize: %w", err)
	}
	if init.ProtocolVersion != protocolVersion {
		return fmt.Errorf("unsupported ACP version %d", init.ProtocolVersion)
	}

	var res sessionResult
	opened := false
	if opts.ResumeID != "" {
		// Prefer resume (no replay). Load replays the conversation as
		// updates, which the translator ignores outside a turn. If neither
		// works the thread continues in a fresh session.
		p := sessionParams{SessionID: opts.ResumeID, Cwd: cwd, MCPServers: []any{}}
		method := ""
		switch {
		case init.canResume():
			method = "session/resume"
		case init.AgentCapabilities.LoadSession:
			method = "session/load"
		}
		if method != "" && s.conn.Call(ctx, method, p, &res) == nil {
			res.SessionID, opened = opts.ResumeID, true
		}
	}
	if !opened {
		if err := s.conn.Call(ctx, "session/new", sessionParams{Cwd: cwd, MCPServers: []any{}}, &res); err != nil {
			return fmt.Errorf("session/new: %w", err)
		}
	}
	s.sessionID = res.SessionID

	mode := ""
	if res.Modes != nil {
		mode = res.Modes.CurrentModeID
		modes := make([]agent.PermissionMode, 0, len(res.Modes.AvailableModes))
		offered := false
		for _, m := range res.Modes.AvailableModes {
			modes = append(modes, agent.PermissionMode{ID: m.ID, Label: m.Name, Description: m.Description, Danger: dangerous(m.ID)})
			offered = offered || m.ID == opts.PermissionMode
		}
		if onModes != nil {
			onModes(modes)
		}
		if offered && opts.PermissionMode != mode {
			if err := s.conn.Call(ctx, "session/set_mode", setModeParams{SessionID: s.sessionID, ModeID: opts.PermissionMode}, nil); err == nil {
				mode = opts.PermissionMode
			}
		}
	}

	s.mu.Lock()
	s.deliver(s.tr.Started(s.sessionID, cwd, mode).events)
	s.mu.Unlock()
	return nil
}

// dangerous guesses which advertised modes skip approvals. ACP modes are
// the agent's own, so this goes by common names (Gemini's "yolo", the
// usual "bypass…" and "full access").
func dangerous(id string) bool {
	id = strings.ToLower(id)
	for _, w := range []string{"yolo", "bypass", "full", "danger", "never"} {
		if strings.Contains(id, w) {
			return true
		}
	}
	return false
}

func (s *session) read(stdout io.Reader) {
	defer close(s.done)
	_ = s.conn.Run(stdout)

	waitErr := s.cmd.Wait()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.dead = true
	if s.closing {
		return
	}
	reason := strings.TrimSpace(s.stderr.String())
	if reason == "" && waitErr != nil {
		reason = waitErr.Error()
	}
	s.deliver(s.tr.Exited(reason).events)
}

func (s *session) onNotify(method string, params json.RawMessage) {
	s.mu.Lock()
	o := s.tr.Notify(method, params)
	s.deliver(o.events)
	s.mu.Unlock()
	s.reply(o.replies)
}

func (s *session) onRequest(id json.RawMessage, method string, params json.RawMessage) {
	s.mu.Lock()
	o := s.tr.Request(id, method, params)
	s.deliver(o.events)
	s.mu.Unlock()
	s.reply(o.replies)
}

// deliver emits events. Callers hold s.mu, which keeps events in order.
func (s *session) deliver(evs []agent.Event) {
	for _, e := range evs {
		if e.Kind == agent.EventTurnCompleted {
			s.running = false
		}
		s.emit(e)
	}
}

// reply answers the agent's requests. It must not be called with s.mu held.
func (s *session) reply(rs []reply) {
	for _, r := range rs {
		if r.err != nil {
			_ = s.conn.ReplyError(r.id, r.err.Code, r.err.Message)
		} else {
			_ = s.conn.Reply(r.id, r.result)
		}
	}
}

// Send starts a turn. session/prompt only returns when the turn ends, so
// it runs in the background and its answer ends the turn.
func (s *session) Send(_ context.Context, in agent.Input) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case s.dead || s.closing:
		return errDead
	case s.running:
		return errBusy
	}
	s.running = true
	s.deliver(s.tr.BeginTurn().events)
	go func() {
		var res promptResult
		err := s.conn.Call(context.Background(), "session/prompt", promptParams{
			SessionID: s.sessionID,
			Prompt:    []contentBlock{{Type: "text", Text: in.Text}},
		}, &res)
		if errors.Is(err, jsonrpc.ErrClosed) {
			return // the process ended; read() reports it
		}
		s.mu.Lock()
		s.deliver(s.tr.Finished(res.StopReason, err).events)
		s.mu.Unlock()
	}()
	return nil
}

func (s *session) Interrupt(context.Context) error {
	s.mu.Lock()
	if !s.running || s.dead {
		s.mu.Unlock()
		return nil
	}
	o := s.tr.Interrupt()
	s.deliver(o.events)
	s.mu.Unlock()
	s.reply(o.replies)
	return s.conn.Notify("session/cancel", cancelParams{SessionID: s.sessionID})
}

func (s *session) RespondApproval(_ context.Context, approvalID string, d agent.Decision) error {
	s.mu.Lock()
	if s.dead {
		s.mu.Unlock()
		return errDead
	}
	o, err := s.tr.Approve(approvalID, d)
	if err == nil {
		s.deliver(o.events)
	}
	s.mu.Unlock()
	if err != nil {
		return err
	}
	s.reply(o.replies)
	return nil
}

// Close ends the process: politely (closing stdin) first, then by force.
func (s *session) Close() error {
	s.mu.Lock()
	if s.closing {
		s.mu.Unlock()
		<-s.done
		return nil
	}
	s.closing = true
	s.mu.Unlock()

	_ = s.stdin.Close()
	select {
	case <-s.done:
		return nil
	case <-time.After(3 * time.Second):
	}
	err := cliproc.KillTree(s.cmd)
	<-s.done
	return err
}
