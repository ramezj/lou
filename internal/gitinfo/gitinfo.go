// Package gitinfo reads where a folder sits in git: its branch, and whether
// it is a linked worktree rather than the main checkout.
package gitinfo

import (
	"context"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/ramezj/lou/internal/cliproc"
)

// Info describes a folder's git state. A folder outside any repository has
// the zero Info.
type Info struct {
	// Repo is true when the folder is inside a git repository.
	Repo bool `json:"repo"`
	// Branch is the checked-out branch, or a short commit id when detached.
	Branch string `json:"branch"`
	// Worktree is true for a linked worktree (`git worktree add`), false for
	// the repository's main checkout.
	Worktree bool `json:"worktree"`
}

// Read returns the git state of dir. Errors (no git, not a repository)
// give the zero Info: callers only display this.
func Read(ctx context.Context, dir string) Info {
	if dir == "" {
		return Info{}
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	out, err := git(ctx, dir, "rev-parse", "--abbrev-ref", "HEAD", "--git-dir", "--git-common-dir")
	if err != nil {
		return Info{}
	}
	lines := strings.Split(strings.TrimSpace(out), "\n")
	if len(lines) != 3 {
		return Info{}
	}
	info := Info{Repo: true, Branch: strings.TrimSpace(lines[0])}
	if info.Branch == "HEAD" {
		if sha, err := git(ctx, dir, "rev-parse", "--short", "HEAD"); err == nil {
			info.Branch = strings.TrimSpace(sha)
		}
	}
	// A linked worktree has its own git dir under the common one.
	gitDir, common := abs(dir, lines[1]), abs(dir, lines[2])
	info.Worktree = gitDir != common
	return info
}

func abs(dir, p string) string {
	p = strings.TrimSpace(p)
	if !filepath.IsAbs(p) {
		p = filepath.Join(dir, p)
	}
	return filepath.Clean(p)
}

func git(ctx context.Context, dir string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", dir}, args...)...)
	cliproc.Configure(cmd)
	out, err := cmd.Output()
	return string(out), err
}
