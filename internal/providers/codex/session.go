package codex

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

// session is one `codex app-server` process hosting one Codex thread. The
// process keeps the thread's context between turns, so a lou thread keeps
// a single process until it is closed or the process dies.
type session struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stderr *cliproc.Tail
	conn   *jsonrpc.Conn
	emit   agent.Emit

	threadID string
	// effort is sent with every turn; empty leaves Codex's own default.
	effort string

	mu      sync.Mutex // guards everything below and the translator
	tr      *translator
	running bool
	closing bool
	dead    bool

	done chan struct{} // closed when the reader goroutine exits
}

var (
	errBusy = errors.New("a turn is already running")
	errDead = errors.New("the Codex process has exited")
)

// handshakeTimeout bounds starting the app-server and its thread.
const handshakeTimeout = 60 * time.Second

func startSession(bin string, extraEnv []string, opts agent.SessionOptions, emit agent.Emit) (*session, error) {
	cmd := exec.Command(bin, "app-server")
	cmd.Dir = opts.Cwd
	if cmd.Dir == "" {
		cmd.Dir, _ = os.UserHomeDir()
	}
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
	s := &session{cmd: cmd, stdin: stdin, stderr: cliproc.NewTail(8 * 1024), emit: emit, tr: newTranslator(), done: make(chan struct{})}
	cmd.Stderr = s.stderr
	s.conn = jsonrpc.New(stdin, "", jsonrpc.Handler{Notify: s.onNotify, Request: s.onRequest})
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start codex: %w", err)
	}
	go s.read(stdout)

	ctx, cancel := context.WithTimeout(context.Background(), handshakeTimeout)
	defer cancel()
	if err := s.handshake(ctx, opts); err != nil {
		_ = s.Close()
		if tail := strings.TrimSpace(s.stderr.String()); tail != "" {
			err = fmt.Errorf("%w: %s", err, tail)
		}
		return nil, fmt.Errorf("start codex: %w", err)
	}
	return s, nil
}

// handshake initializes the connection and starts (or resumes) the thread.
func (s *session) handshake(ctx context.Context, opts agent.SessionOptions) error {
	if err := initialize(ctx, s.conn); err != nil {
		return err
	}
	s.effort = opts.Effort
	mode := modeFor(opts.PermissionMode)
	p := threadParams{Cwd: opts.Cwd, ApprovalPolicy: mode.approval, Sandbox: mode.sandbox}
	if opts.Model != "" && opts.Model != defaultModel {
		p.Model = opts.Model
	}
	method := "thread/start"
	if opts.ResumeID != "" {
		method, p.ThreadID = "thread/resume", opts.ResumeID
	}
	var res threadResponse
	if err := s.conn.Call(ctx, method, p, &res); err != nil {
		return fmt.Errorf("%s: %w", method, err)
	}
	s.threadID = res.Thread.ID
	s.mu.Lock()
	s.deliver(s.tr.Started(res.Thread.ID, res.Model, res.Cwd, mode.id).events)
	s.mu.Unlock()
	return nil
}

// initialize performs the app-server handshake.
func initialize(ctx context.Context, conn *jsonrpc.Conn) error {
	var p initializeParams
	p.ClientInfo = clientInfo{Name: "lou", Title: "lou", Version: "0.1.0"}
	if err := conn.Call(ctx, "initialize", p, nil); err != nil {
		return fmt.Errorf("initialize: %w", err)
	}
	return conn.Notify("initialized", nil)
}

// read runs the connection until Codex's stdout closes.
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

// reply answers Codex's requests. It must not be called with s.mu held.
func (s *session) reply(rs []reply) {
	for _, r := range rs {
		if r.err != nil {
			_ = s.conn.ReplyError(r.id, r.err.Code, r.err.Message)
		} else {
			_ = s.conn.Reply(r.id, r.result)
		}
	}
}

func (s *session) Send(ctx context.Context, in agent.Input) error {
	s.mu.Lock()
	switch {
	case s.dead || s.closing:
		s.mu.Unlock()
		return errDead
	case s.running:
		s.mu.Unlock()
		return errBusy
	}
	s.running = true
	s.deliver(s.tr.BeginTurn().events)
	s.mu.Unlock()

	var res turnResponse
	err := s.conn.Call(ctx, "turn/start", turnStartParams{
		ThreadID: s.threadID,
		Input:    []userInput{{Type: "text", Text: in.Text, TextElements: []any{}}},
		Effort:   s.effort,
	}, &res)
	s.mu.Lock()
	defer s.mu.Unlock()
	if err != nil {
		if s.tr.inTurn {
			var o out
			s.tr.endTurn(&o, &agent.TurnResult{Status: agent.TurnFailed, Error: err.Error()})
			s.deliver(o.events)
		}
		return fmt.Errorf("turn/start: %w", err)
	}
	s.tr.TurnAccepted(res.Turn.ID)
	return nil
}

func (s *session) Interrupt(ctx context.Context) error {
	s.mu.Lock()
	if !s.running || s.dead {
		s.mu.Unlock()
		return nil
	}
	turnID := s.tr.Interrupt()
	s.mu.Unlock()
	if turnID == "" {
		return nil // Codex hasn't named the turn yet; it ends as interrupted
	}
	return s.conn.Call(ctx, "turn/interrupt", turnInterruptParams{ThreadID: s.threadID, TurnID: turnID}, nil)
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
