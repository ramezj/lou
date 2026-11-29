package gitinfo

import (
	"context"
	"os/exec"
	"path/filepath"
	"testing"
)

func run(t *testing.T, dir string, args ...string) {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
}

func TestRead(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	ctx := context.Background()
	root := t.TempDir()
	repo := filepath.Join(root, "repo")
	run(t, root, "init", "-q", "-b", "main", repo)
	run(t, repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "first")

	if got := Read(ctx, repo); got != (Info{Repo: true, Branch: "main"}) {
		t.Errorf("main checkout: %+v", got)
	}

	wt := filepath.Join(root, "wt")
	run(t, repo, "worktree", "add", "-q", "-b", "lou/feature", wt)
	if got := Read(ctx, wt); got != (Info{Repo: true, Branch: "lou/feature", Worktree: true}) {
		t.Errorf("worktree: %+v", got)
	}

	if got := Read(ctx, root); got != (Info{}) {
		t.Errorf("outside a repo: %+v", got)
	}
	if got := Read(ctx, ""); got != (Info{}) {
		t.Errorf("empty dir: %+v", got)
	}
}
