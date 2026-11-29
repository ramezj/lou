// Package cliproc is the process plumbing shared by lou's CLI adapters
// (Claude Code, Codex, ACP agents): finding the binary, starting it without
// a console window, killing its whole process tree, and keeping the tail of
// its stderr for error messages.
package cliproc

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
)

// Find locates an agent CLI. In order: the env var override (if set), then
// each preferred path (native installers, which beat npm shims that may come
// earlier on PATH on Windows), then PATH. On Windows ".exe" is added to
// preferred paths that have no extension.
func Find(name, envVar string, preferred ...string) (string, error) {
	if envVar != "" {
		if p := os.Getenv(envVar); p != "" {
			return p, nil
		}
	}
	for _, p := range preferred {
		if runtime.GOOS == "windows" && filepath.Ext(p) == "" {
			p += ".exe"
		}
		if fi, err := os.Stat(p); err == nil && !fi.IsDir() {
			return p, nil
		}
	}
	path, err := exec.LookPath(name)
	if err != nil {
		return "", errors.New(name + " is not installed")
	}
	return path, nil
}

// Home returns path elements joined under the user's home folder, or ""
// when there is no home folder.
func Home(elem ...string) string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(append([]string{home}, elem...)...)
}

// Tail keeps the last n bytes written to it (for a child's stderr).
type Tail struct {
	mu  sync.Mutex
	n   int
	buf []byte
}

// NewTail returns a Tail that keeps n bytes.
func NewTail(n int) *Tail { return &Tail{n: n} }

func (b *Tail) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.buf = append(b.buf, p...)
	if len(b.buf) > b.n {
		b.buf = b.buf[len(b.buf)-b.n:]
	}
	return len(p), nil
}

func (b *Tail) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return string(b.buf)
}
