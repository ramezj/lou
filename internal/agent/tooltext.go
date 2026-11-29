package agent

import "strings"

// Helpers adapters share when filling in ToolCall, so titles and outputs
// look the same whichever agent produced them.

// MaxOutput caps tool output kept in events, so one huge command result
// can't bloat the database or the UI.
const MaxOutput = 32 * 1024

// BaseName returns the last element of a path, treating both / and \ as
// separators. filepath.Base only knows the host OS's separator, but tool
// inputs can carry Windows paths on any OS (and the reverse).
func BaseName(p string) string {
	p = strings.TrimRight(p, `/\`)
	if i := strings.LastIndexAny(p, `/\`); i >= 0 {
		return p[i+1:]
	}
	return p
}

// FirstLine returns the first line of s, marked with " …" if more follow.
func FirstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		return strings.TrimSpace(s[:i]) + " …"
	}
	return s
}

// CapOutput trims tool output to MaxOutput bytes.
func CapOutput(s string) string {
	if len(s) <= MaxOutput {
		return s
	}
	return strings.ToValidUTF8(s[:MaxOutput], "") + "\n… (output truncated)"
}
