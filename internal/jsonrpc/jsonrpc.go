// Package jsonrpc is a small JSON-RPC 2.0 connection over newline-delimited
// JSON, the transport that agent CLIs such as Codex's app-server and ACP
// agents speak on stdio.
//
// Both sides can send requests: lou calls the agent (start a thread, send a
// turn), and the agent calls lou (ask for approval). Incoming notifications
// and requests are handed to callbacks one at a time, in the order they
// arrive, on the reading goroutine.
package jsonrpc

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"sync"
)

// Message is one JSON-RPC message: a request (ID and Method), a
// notification (Method only) or a response (ID and Result or Error).
type Message struct {
	Version string          `json:"jsonrpc,omitempty"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *Error          `json:"error,omitempty"`
}

// Error is a JSON-RPC error object.
type Error struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

func (e *Error) Error() string { return fmt.Sprintf("%s (code %d)", e.Message, e.Code) }

// Standard error codes.
const (
	CodeMethodNotFound = -32601
	CodeInternal       = -32603
)

// ErrClosed is returned by calls that were pending or made after the
// connection closed.
var ErrClosed = errors.New("connection closed")

// Handler receives incoming messages. Notify gets notifications; Request
// gets requests and must answer each one, now or later, with Reply or
// ReplyError. Both run on the reading goroutine, so they must not block on
// Call (its response could never be read).
type Handler struct {
	Notify  func(method string, params json.RawMessage)
	Request func(id json.RawMessage, method string, params json.RawMessage)
}

// Conn is one JSON-RPC connection.
type Conn struct {
	w       io.Writer
	version string
	h       Handler

	wmu sync.Mutex // serializes writes

	mu      sync.Mutex
	nextID  int64
	pending map[string]chan Message
	closed  bool
}

// New returns a connection writing to w. Version is the "jsonrpc" field to
// send: "2.0", or "" for peers that omit it (Codex's app-server). Call Run
// to start reading.
func New(w io.Writer, version string, h Handler) *Conn {
	return &Conn{w: w, version: version, h: h, pending: map[string]chan Message{}}
}

// Run reads messages from r until it ends, then fails pending calls with
// ErrClosed. Lines that aren't JSON objects (log output) are skipped.
func (c *Conn) Run(r io.Reader) error {
	br := bufio.NewReaderSize(r, 64*1024)
	var err error
	for {
		var line []byte
		line, err = br.ReadBytes('\n')
		if line = bytes.TrimSpace(line); len(line) > 0 && line[0] == '{' {
			var m Message
			if json.Unmarshal(line, &m) == nil {
				c.dispatch(m)
			}
		}
		if err != nil {
			break
		}
	}
	c.mu.Lock()
	c.closed = true
	for id, ch := range c.pending {
		close(ch)
		delete(c.pending, id)
	}
	c.mu.Unlock()
	if errors.Is(err, io.EOF) {
		return nil
	}
	return err
}

func (c *Conn) dispatch(m Message) {
	switch {
	case m.Method != "" && len(m.ID) > 0:
		if c.h.Request != nil {
			c.h.Request(m.ID, m.Method, m.Params)
		} else {
			_ = c.ReplyError(m.ID, CodeMethodNotFound, "method not found: "+m.Method)
		}
	case m.Method != "":
		if c.h.Notify != nil {
			c.h.Notify(m.Method, m.Params)
		}
	case len(m.ID) > 0:
		key := string(bytes.TrimSpace(m.ID))
		c.mu.Lock()
		ch, ok := c.pending[key]
		delete(c.pending, key)
		c.mu.Unlock()
		if ok {
			ch <- m
		}
	}
}

// Call sends a request and waits for its response, decoding the result into
// result (if not nil).
func (c *Conn) Call(ctx context.Context, method string, params, result any) error {
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return ErrClosed
	}
	c.nextID++
	id := strconv.FormatInt(c.nextID, 10)
	ch := make(chan Message, 1)
	c.pending[id] = ch
	c.mu.Unlock()

	if err := c.send(Message{ID: json.RawMessage(id), Method: method, Params: raw(params)}); err != nil {
		c.forget(id)
		return err
	}
	select {
	case m, ok := <-ch:
		if !ok {
			return ErrClosed
		}
		if m.Error != nil {
			return m.Error
		}
		if result != nil && len(m.Result) > 0 {
			return json.Unmarshal(m.Result, result)
		}
		return nil
	case <-ctx.Done():
		c.forget(id)
		return ctx.Err()
	}
}

func (c *Conn) forget(id string) {
	c.mu.Lock()
	delete(c.pending, id)
	c.mu.Unlock()
}

// Notify sends a notification.
func (c *Conn) Notify(method string, params any) error {
	return c.send(Message{Method: method, Params: raw(params)})
}

// Reply answers a request from the peer.
func (c *Conn) Reply(id json.RawMessage, result any) error {
	r := raw(result)
	if r == nil {
		r = json.RawMessage("null")
	}
	return c.send(Message{ID: id, Result: r})
}

// ReplyError answers a request from the peer with an error.
func (c *Conn) ReplyError(id json.RawMessage, code int, msg string) error {
	return c.send(Message{ID: id, Error: &Error{Code: code, Message: msg}})
}

func (c *Conn) send(m Message) error {
	m.Version = c.version
	b, err := json.Marshal(m)
	if err != nil {
		return err
	}
	c.wmu.Lock()
	defer c.wmu.Unlock()
	if _, err := c.w.Write(append(b, '\n')); err != nil {
		return fmt.Errorf("write: %w", err)
	}
	return nil
}

func raw(v any) json.RawMessage {
	if v == nil {
		return nil
	}
	if r, ok := v.(json.RawMessage); ok {
		return r
	}
	b, err := json.Marshal(v)
	if err != nil {
		return nil
	}
	return b
}
