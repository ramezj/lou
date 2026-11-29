package worktree

import (
	"context"
	"os/exec"
	"path/filepath"
	"testing"
)

func run(t *testing.T, dir string, args ...string) {
	t.Helper()
	if out, err := exec.Command("git", append([]string{"-C", dir}, args...)...).CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
}

func TestCreateAndList(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	ctx := context.Background()
	tmp := t.TempDir()
	repo := filepath.Join(tmp, "proj")
	run(t, tmp, "init", "-q", "-b", "main", repo)
	run(t, repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "first")
	root := filepath.Join(tmp, "wt")

	w, err := Create(ctx, repo, root, "lou/", "fix-login")
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(root, "proj", "fix-login"); w.Path != want || w.Branch != "lou/fix-login" {
		t.Fatalf("created %+v, want path %s", w, want)
	}

	// From inside the worktree, a new one still lands under the main repo's name.
	w2, err := Create(ctx, w.Path, root, "lou/", "second")
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(root, "proj", "second"); w2.Path != want {
		t.Fatalf("nested create at %s, want %s", w2.Path, want)
	}

	if _, err := Create(ctx, repo, root, "lou/", "fix-login"); err == nil {
		t.Fatal("creating the same worktree twice should fail")
	}

	list, err := List(ctx, repo)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 3 || !list[0].Main || list[0].Branch != "main" || list[1].Branch != "lou/fix-login" || list[1].Main {
		t.Fatalf("list: %+v", list)
	}

	if _, err := Create(ctx, tmp, root, "lou/", "x"); err == nil {
		t.Fatal("a folder outside git should fail")
	}
}

func TestName(t *testing.T) {
	for in, want := range map[string]string{
		"Fix the login bug!": "fix-the-login-bug",
		"  ":                 "thread",
		"Refactor: the agent registry, now please": "refactor-the-agent-registry-now",
		"Ünïcode only 😀":                           "n-code-only",
	} {
		if got := Name(in); got != want {
			t.Errorf("Name(%q) = %q, want %q", in, got, want)
		}
	}
}
