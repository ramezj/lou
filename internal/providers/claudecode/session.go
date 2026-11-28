package claudecode

import (
	"bufio"
	"bytes"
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
)

// session is one long-lived `claude -p` process. Claude Code accepts many
// turns over one stdin stream and keeps context between them, so a thread
// keeps a single process until it is closed or the process dies.
type session struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stderr *tailBuffer
	emit   agent.Emit

	wmu sync.Mutex // serializes writes to stdin

	mu      sync.Mutex // guards everything below and the translator
	tr      *translator
	running bool
	closing bool
	dead    bool

	done chan struct{} // closed when the reader goroutine exits
}

// defaultModel means "don't pass --model; let Claude Code decide".
const defaultModel = "default"

var (
	errBusy = errors.New("a turn is already running")
	errDead = errors.New("the Claude Code process has exited")
)

// buildArgs returns the claude command line for a session.
func buildArgs(opts agent.SessionOptions) []string {
	args := []string{
		"-p",
		"--input-format", "stream-json",
		"--output-format", "stream-json",
		"--verbose",
		"--include-partial-messages",
		// Ask lou (over stdio) whenever a tool needs permission.
		"--permission-prompt-tool", "stdio",
	}
	if opts.Model != "" && opts.Model != defaultModel {
		args = append(args, "--model", opts.Model)
	}
	if opts.PermissionMode != "" {
		args = append(args, "--permission-mode", opts.PermissionMode)
	}
	if opts.ResumeID != "" {
		args = append(args, "--resume", opts.ResumeID)
	}
	return args
}

// childEnv is the environment for claude: lou's own, minus variables that
// make Claude Code think it is nested inside another Claude Code session.
func childEnv(extra []string) []string {
	var env []string
	for _, kv := range os.Environ() {
		if strings.HasPrefix(strings.ToUpper(kv), "CLAUDECODE=") {
			continue
		}
		env = append(env, kv)
	}
	return append(env, extra...)
}

func startSession(bin string, extraEnv []string, opts agent.SessionOptions, emit agent.Emit) (*session, error) {
	cmd := exec.Command(bin, buildArgs(opts)...)
	cmd.Dir = opts.Cwd
	if cmd.Dir == "" {
		cmd.Dir, _ = os.UserHomeDir()
	}
	cmd.Env = childEnv(extraEnv)
	configureProc(cmd)

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	s := &session{cmd: cmd, stdin: stdin, stderr: newTailBuffer(8 * 1024), emit: emit, tr: newTranslator(), done: make(chan struct{})}
	cmd.Stderr = s.stderr
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start claude: %w", err)
	}
	go s.read(stdout)
	return s, nil
}

// read processes claude's stdout until it closes.
func (s *session) read(stdout io.Reader) {
	defer close(s.done)
	r := bufio.NewReaderSize(stdout, 64*1024)
	for {
		line, err := r.ReadBytes('\n')
		if line = bytes.TrimSpace(line); len(line) > 0 {
			s.mu.Lock()
			o := s.tr.Line(line)
			s.deliver(o.events)
			s.mu.Unlock()
			s.write(o.replies...)
		}
		if err != nil {
			break
		}
	}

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

// deliver emits events. Callers hold s.mu, which keeps events in order.
func (s *session) deliver(evs []agent.Event) {
	for _, e := range evs {
		if e.Kind == agent.EventTurnCompleted {
			s.running = false
		}
		s.emit(e)
	}
}

// write sends lines to claude's stdin. It must not be called with s.mu held:
// a full pipe would otherwise block the reader and deadlock.
func (s *session) write(lines ...[]byte) error {
	if len(lines) == 0 {
		return nil
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	for _, l := range lines {
		if _, err := s.stdin.Write(append(l, '\n')); err != nil {
			return fmt.Errorf("write to claude: %w", err)
		}
	}
	return nil
}

func (s *session) Send(_ context.Context, in agent.Input) error {
	line, err := json.Marshal(userInput{Type: "user", Message: userMessage{Role: "user", Content: in.Text}})
	if err != nil {
		return err
	}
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
	return s.write(line)
}

func (s *session) Interrupt(context.Context) error {
	s.mu.Lock()
	if !s.running || s.dead {
		s.mu.Unlock()
		return nil
	}
	line := s.tr.Interrupt()
	s.mu.Unlock()
	return s.write(line)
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
	return s.write(o.replies...)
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

	s.wmu.Lock()
	_ = s.stdin.Close()
	s.wmu.Unlock()

	select {
	case <-s.done:
		return nil
	case <-time.After(3 * time.Second):
	}
	err := killTree(s.cmd)
	<-s.done
	return err
}

// tailBuffer keeps the last n bytes written to it (for stderr).
type tailBuffer struct {
	mu  sync.Mutex
	n   int
	buf []byte
}

func newTailBuffer(n int) *tailBuffer { return &tailBuffer{n: n} }

func (b *tailBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.buf = append(b.buf, p...)
	if len(b.buf) > b.n {
		b.buf = b.buf[len(b.buf)-b.n:]
	}
	return len(p), nil
}

func (b *tailBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return string(b.buf)
}
