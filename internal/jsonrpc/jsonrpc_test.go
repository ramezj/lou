package jsonrpc

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"
	"time"
)

// pair wires a Conn to an in-memory fake agent: what the Conn writes comes
// out of the returned reader, and what the test writes to the returned
// writer reaches the Conn.
func pair(t *testing.T, version string, h Handler) (*Conn, *bufio.Reader, io.WriteCloser, chan error) {
	t.Helper()
	toPeerR, toPeerW := io.Pipe()
	fromPeerR, fromPeerW := io.Pipe()
	c := New(toPeerW, version, h)
	done := make(chan error, 1)
	go func() { done <- c.Run(fromPeerR) }()
	t.Cleanup(func() { fromPeerW.Close(); toPeerR.Close() })
	return c, bufio.NewReader(toPeerR), fromPeerW, done
}

func readMsg(t *testing.T, r *bufio.Reader) Message {
	t.Helper()
	line, err := r.ReadBytes('\n')
	if err != nil {
		t.Fatal(err)
	}
	var m Message
	if err := json.Unmarshal(line, &m); err != nil {
		t.Fatalf("bad json %q: %v", line, err)
	}
	return m
}

func TestCallGetsItsResult(t *testing.T) {
	c, out, in, _ := pair(t, "2.0", Handler{})
	got := make(chan error, 1)
	var res struct{ OK bool }
	go func() { got <- c.Call(context.Background(), "ping", map[string]int{"n": 1}, &res) }()

	req := readMsg(t, out)
	if req.Method != "ping" || req.Version != "2.0" || string(req.Params) != `{"n":1}` {
		t.Fatalf("request = %+v", req)
	}
	io.WriteString(in, `{"jsonrpc":"2.0","id":`+string(req.ID)+`,"result":{"OK":true}}`+"\n")
	if err := <-got; err != nil || !res.OK {
		t.Fatalf("err=%v res=%+v", err, res)
	}
}

func TestCallReturnsPeerError(t *testing.T) {
	c, out, in, _ := pair(t, "", Handler{})
	got := make(chan error, 1)
	go func() { got <- c.Call(context.Background(), "boom", nil, nil) }()
	req := readMsg(t, out)
	if req.Version != "" {
		t.Fatalf("version should be omitted, got %q", req.Version)
	}
	io.WriteString(in, `{"id":`+string(req.ID)+`,"error":{"code":-1,"message":"nope"}}`+"\n")
	var e *Error
	if err := <-got; !errors.As(err, &e) || e.Message != "nope" {
		t.Fatalf("err = %v", err)
	}
}

func TestNotificationsAndRequestsArriveInOrder(t *testing.T) {
	var seen []string
	done := make(chan struct{})
	var c *Conn
	c, out, in, _ := pair(t, "2.0", Handler{
		Notify: func(method string, _ json.RawMessage) { seen = append(seen, "n:"+method) },
		Request: func(id json.RawMessage, method string, _ json.RawMessage) {
			seen = append(seen, "r:"+method)
			c.Reply(id, map[string]string{"decision": "accept"})
			close(done)
		},
	})
	// The handler's reply blocks on the pipe until it is read, so read it
	// while the peer is still writing.
	replies := make(chan Message, 1)
	go func() { replies <- readMsg(t, out) }()
	io.WriteString(in, "starting up (not json)\n")
	io.WriteString(in, `{"method":"a"}`+"\n"+`{"method":"b"}`+"\n"+`{"id":7,"method":"approve","params":{}}`+"\n")
	<-done
	if strings.Join(seen, ",") != "n:a,n:b,r:approve" {
		t.Fatalf("seen = %v", seen)
	}
	reply := <-replies
	if string(reply.ID) != "7" || string(reply.Result) != `{"decision":"accept"}` {
		t.Fatalf("reply = %+v", reply)
	}
}

func TestUnhandledRequestGetsMethodNotFound(t *testing.T) {
	_, out, in, _ := pair(t, "2.0", Handler{})
	replies := make(chan Message, 1)
	go func() { replies <- readMsg(t, out) }()
	io.WriteString(in, `{"id":"x","method":"mystery"}`+"\n")
	reply := <-replies
	if reply.Error == nil || reply.Error.Code != CodeMethodNotFound || string(reply.ID) != `"x"` {
		t.Fatalf("reply = %+v", reply)
	}
}

func TestCloseFailsPendingCalls(t *testing.T) {
	c, out, in, done := pair(t, "2.0", Handler{})
	got := make(chan error, 1)
	go func() { got <- c.Call(context.Background(), "slow", nil, nil) }()
	readMsg(t, out)
	in.Close()
	if err := <-got; !errors.Is(err, ErrClosed) {
		t.Fatalf("err = %v", err)
	}
	if err := <-done; err != nil {
		t.Fatalf("run = %v", err)
	}
	if err := c.Call(context.Background(), "after", nil, nil); !errors.Is(err, ErrClosed) {
		t.Fatalf("call after close = %v", err)
	}
}

func TestCallHonorsContext(t *testing.T) {
	c, out, _, _ := pair(t, "2.0", Handler{})
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	got := make(chan error, 1)
	go func() { got <- c.Call(ctx, "never", nil, nil) }()
	readMsg(t, out)
	if err := <-got; !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v", err)
	}
}
