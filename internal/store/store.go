// Package store persists threads and their canonical events in SQLite.
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	_ "modernc.org/sqlite" // pure-Go SQLite driver, no cgo
)

// ErrNotFound is returned when a thread doesn't exist.
var ErrNotFound = errors.New("not found")

// Thread is a stored conversation.
type Thread struct {
	ID                string    `json:"id"`
	Title             string    `json:"title"`
	ProviderID        string    `json:"providerId"`
	Model             string    `json:"model"`
	PermissionMode    string    `json:"permissionMode"`
	Effort            string    `json:"effort"`
	Cwd               string    `json:"cwd"`
	ProviderSessionID string    `json:"providerSessionId"`
	CreatedAt         time.Time `json:"createdAt"`
	UpdatedAt         time.Time `json:"updatedAt"`
}

// StoredEvent is an event as persisted: its JSON plus ordering metadata.
type StoredEvent struct {
	ThreadID string
	Seq      int64
	Kind     string
	Data     []byte
}

// Store is a SQLite-backed store.
type Store struct{ db *sql.DB }

const schema = `
CREATE TABLE IF NOT EXISTS threads (
	id                  TEXT PRIMARY KEY,
	title               TEXT NOT NULL,
	provider_id         TEXT NOT NULL,
	model               TEXT NOT NULL DEFAULT '',
	permission_mode     TEXT NOT NULL DEFAULT '',
	effort              TEXT NOT NULL DEFAULT '',
	cwd                 TEXT NOT NULL DEFAULT '',
	provider_session_id TEXT NOT NULL DEFAULT '',
	created_at          INTEGER NOT NULL,
	updated_at          INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
	thread_id  TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
	seq        INTEGER NOT NULL,
	kind       TEXT NOT NULL,
	data       BLOB NOT NULL,
	PRIMARY KEY (thread_id, seq)
);
`

// Open opens (and migrates) the database at path. Use ":memory:" in tests.
func Open(path string) (*Store, error) {
	dsn := path + "?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)"
	if path == ":memory:" {
		dsn = "file::memory:?_pragma=foreign_keys(1)"
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// SQLite allows one writer; a single connection keeps things simple and
	// keeps an in-memory database alive.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	// Columns added after the first release. SQLite has no ADD COLUMN IF
	// NOT EXISTS, so a "duplicate column" error means it's already there.
	for _, col := range []string{`effort TEXT NOT NULL DEFAULT ''`} {
		if _, err := db.Exec(`ALTER TABLE threads ADD COLUMN ` + col); err != nil && !strings.Contains(err.Error(), "duplicate column") {
			db.Close()
			return nil, fmt.Errorf("migrate: %w", err)
		}
	}
	return &Store{db: db}, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }

// CreateThread inserts a thread.
func (s *Store) CreateThread(ctx context.Context, t Thread) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO threads
		(id, title, provider_id, model, permission_mode, effort, cwd, provider_session_id, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		t.ID, t.Title, t.ProviderID, t.Model, t.PermissionMode, t.Effort, t.Cwd, t.ProviderSessionID,
		t.CreatedAt.UnixMilli(), t.UpdatedAt.UnixMilli())
	return err
}

const threadCols = `id, title, provider_id, model, permission_mode, effort, cwd, provider_session_id, created_at, updated_at`

func scanThread(row interface{ Scan(...any) error }) (Thread, error) {
	var t Thread
	var created, updated int64
	err := row.Scan(&t.ID, &t.Title, &t.ProviderID, &t.Model, &t.PermissionMode, &t.Effort, &t.Cwd,
		&t.ProviderSessionID, &created, &updated)
	t.CreatedAt, t.UpdatedAt = time.UnixMilli(created), time.UnixMilli(updated)
	return t, err
}

// GetThread returns one thread.
func (s *Store) GetThread(ctx context.Context, id string) (Thread, error) {
	t, err := scanThread(s.db.QueryRowContext(ctx, `SELECT `+threadCols+` FROM threads WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return t, ErrNotFound
	}
	return t, err
}

// ListThreads returns all threads, most recently updated first.
func (s *Store) ListThreads(ctx context.Context) ([]Thread, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+threadCols+` FROM threads ORDER BY updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Thread{}
	for rows.Next() {
		t, err := scanThread(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// SetProviderSession records the provider's session id and model for resume.
func (s *Store) SetProviderSession(ctx context.Context, threadID, sessionID, model string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE threads SET provider_session_id = ?, model = CASE WHEN ? = '' THEN model ELSE ? END, updated_at = ? WHERE id = ?`,
		sessionID, model, model, time.Now().UnixMilli(), threadID)
	return err
}

// UpdateThreadSettings changes a thread's model, permission mode and
// reasoning effort.
func (s *Store) UpdateThreadSettings(ctx context.Context, threadID, model, permissionMode, effort string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE threads SET model = ?, permission_mode = ?, effort = ?, updated_at = ? WHERE id = ?`,
		model, permissionMode, effort, time.Now().UnixMilli(), threadID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// RenameThread changes a thread's title.
func (s *Store) RenameThread(ctx context.Context, threadID, title string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE threads SET title = ?, updated_at = ? WHERE id = ?`,
		title, time.Now().UnixMilli(), threadID)
	return err
}

// DeleteThread removes a thread and its events.
func (s *Store) DeleteThread(ctx context.Context, threadID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM threads WHERE id = ?`, threadID)
	return err
}

// AppendEvent stores an event and bumps the thread's updated_at.
func (s *Store) AppendEvent(ctx context.Context, e StoredEvent) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `INSERT INTO events (thread_id, seq, kind, data) VALUES (?, ?, ?, ?)`,
		e.ThreadID, e.Seq, e.Kind, e.Data); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE threads SET updated_at = ? WHERE id = ?`,
		time.Now().UnixMilli(), e.ThreadID); err != nil {
		return err
	}
	return tx.Commit()
}

// Events returns a thread's events in order.
func (s *Store) Events(ctx context.Context, threadID string) ([]StoredEvent, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT thread_id, seq, kind, data FROM events WHERE thread_id = ? ORDER BY seq`, threadID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []StoredEvent{}
	for rows.Next() {
		var e StoredEvent
		if err := rows.Scan(&e.ThreadID, &e.Seq, &e.Kind, &e.Data); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// MaxSeq returns the highest event sequence number for a thread (0 if none).
func (s *Store) MaxSeq(ctx context.Context, threadID string) (int64, error) {
	var n sql.NullInt64
	err := s.db.QueryRowContext(ctx, `SELECT MAX(seq) FROM events WHERE thread_id = ?`, threadID).Scan(&n)
	return n.Int64, err
}
