// Package worktree creates and lists git worktrees, so a thread can work on
// its own branch in its own folder without touching the user's checkout.
package worktree

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/ramezj/lou/internal/cliproc"
)

// Worktree is one checkout of a repository.
type Worktree struct {
	Path   string `json:"path"`
	Branch string `json:"branch"`
	// Main is the repository's original checkout.
	Main bool `json:"main"`
}

// Root is where lou puts new worktrees: ~/.lou/worktrees.
func Root() string { return cliproc.Home(".lou", "worktrees") }

// Create adds a worktree for the repository containing dir, on a new branch
// named prefix+name, under root/<repo>/<name>. It returns its folder.
func Create(ctx context.Context, dir, root, prefix, name string) (Worktree, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	top, err := git(ctx, dir, "rev-parse", "--show-toplevel")
	if err != nil {
		return Worktree{}, errors.New("not a git repository")
	}
	top = strings.TrimSpace(top)
	// Worktrees of worktrees still belong to the main repository.
	if list, err := List(ctx, top); err == nil {
		for _, w := range list {
			if w.Main {
				top = w.Path
			}
		}
	}
	path := filepath.Join(root, filepath.Base(top), name)
	if _, err := os.Stat(path); err == nil {
		return Worktree{}, fmt.Errorf("%s already exists", path)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return Worktree{}, err
	}
	branch := prefix + name
	if _, err := git(ctx, top, "worktree", "add", "-b", branch, path); err != nil {
		return Worktree{}, err
	}
	return Worktree{Path: path, Branch: branch}, nil
}

// List returns the worktrees of the repository containing dir, main
// checkout first.
func List(ctx context.Context, dir string) ([]Worktree, error) {
	out, err := git(ctx, dir, "worktree", "list", "--porcelain")
	if err != nil {
		return nil, err
	}
	var list []Worktree
	sc := bufio.NewScanner(strings.NewReader(out))
	for sc.Scan() {
		line := sc.Text()
		switch {
		case strings.HasPrefix(line, "worktree "):
			list = append(list, Worktree{Path: filepath.Clean(strings.TrimPrefix(line, "worktree ")), Main: len(list) == 0})
		case strings.HasPrefix(line, "branch ") && len(list) > 0:
			list[len(list)-1].Branch = strings.TrimPrefix(strings.TrimPrefix(line, "branch "), "refs/heads/")
		}
	}
	return list, sc.Err()
}

// Name makes a short branch-safe name from free text, e.g. a prompt:
// "Fix the login bug!" becomes "fix-the-login-bug". It falls back to
// "thread" and keeps at most five words.
func Name(text string) string {
	var words []string
	for _, f := range strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
	}) {
		words = append(words, f)
		if len(words) == 5 {
			break
		}
	}
	if len(words) == 0 {
		return "thread"
	}
	return strings.Join(words, "-")
}

func git(ctx context.Context, dir string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", dir}, args...)...)
	cliproc.Configure(cmd)
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		if msg := strings.TrimSpace(stderr.String()); msg != "" {
			return "", fmt.Errorf("git %s: %s", args[0], msg)
		}
		return "", err
	}
	return string(out), nil
}
