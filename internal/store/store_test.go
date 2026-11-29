package store

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

// A database made before the effort column existed gains it on Open, and
// the thread's settings round-trip through it.
func TestOpenAddsNewColumns(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	old, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := old.Exec(`CREATE TABLE threads (
		id TEXT PRIMARY KEY, title TEXT NOT NULL, provider_id TEXT NOT NULL,
		model TEXT NOT NULL DEFAULT '', permission_mode TEXT NOT NULL DEFAULT '',
		cwd TEXT NOT NULL DEFAULT '', provider_session_id TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`); err != nil {
		t.Fatal(err)
	}
	if _, err := old.Exec(`INSERT INTO threads VALUES ('t1', 'old', 'codex', 'm', 'auto', '', '', 1, 1)`); err != nil {
		t.Fatal(err)
	}
	old.Close()

	for range 2 { // opening twice must not fail on the existing column
		s, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		s.Close()
	}
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := context.Background()
	if th, err := s.GetThread(ctx, "t1"); err != nil || th.Effort != "" {
		t.Fatalf("old thread: %+v, %v", th, err)
	}
	if err := s.UpdateThreadSettings(ctx, "t1", "m2", "read-only", "high"); err != nil {
		t.Fatal(err)
	}
	th, _ := s.GetThread(ctx, "t1")
	if th.Model != "m2" || th.PermissionMode != "read-only" || th.Effort != "high" {
		t.Fatalf("settings not saved: %+v", th)
	}

	now := time.Now()
	if err := s.CreateThread(ctx, Thread{ID: "t2", Title: "new", ProviderID: "claude-code", Effort: "max", CreatedAt: now, UpdatedAt: now}); err != nil {
		t.Fatal(err)
	}
	if th, _ := s.GetThread(ctx, "t2"); th.Effort != "max" {
		t.Fatalf("effort on create: %+v", th)
	}
}
