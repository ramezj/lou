package claudecode

import (
	"strings"

	"github.com/ramezj/lou/internal/agent"
)

// baseName returns the last element of a path, treating both / and \ as
// separators. filepath.Base only knows the host OS's separator, but tool
// inputs can carry Windows paths on any OS (and the reverse).
func baseName(p string) string {
	p = strings.TrimRight(p, `/\`)
	if i := strings.LastIndexAny(p, `/\`); i >= 0 {
		return p[i+1:]
	}
	return p
}

// maxOutput caps tool output kept in events, so one huge command result
// can't bloat the database or the UI.
const maxOutput = 32 * 1024

// toolCall maps a Claude Code tool invocation onto lou's canonical ToolCall.
func toolCall(name string, input map[string]any) agent.ToolCall {
	str := func(k string) string {
		s, _ := input[k].(string)
		return s
	}
	tc := agent.ToolCall{Name: name, Input: input, Kind: agent.ToolOther}

	switch name {
	case "Bash", "PowerShell":
		tc.Kind = agent.ToolCommand
		tc.Command = str("command")
		tc.Title = firstLine(tc.Command)
		if d := str("description"); d != "" && tc.Title == "" {
			tc.Title = d
		}
	case "Write", "Edit", "MultiEdit", "NotebookEdit":
		tc.Kind = agent.ToolFileChange
		p := str("file_path")
		if p == "" {
			p = str("notebook_path")
		}
		if p != "" {
			tc.Paths = []string{p}
			tc.Title = baseName(p)
		}
	case "Read":
		tc.Kind = agent.ToolRead
		if p := str("file_path"); p != "" {
			tc.Paths = []string{p}
			tc.Title = baseName(p)
		}
	case "Grep", "Glob", "LS":
		tc.Kind = agent.ToolSearch
		tc.Title = str("pattern")
		if tc.Title == "" {
			tc.Title = str("path")
		}
	case "WebFetch", "WebSearch":
		tc.Kind = agent.ToolWeb
		tc.Title = str("url")
		if tc.Title == "" {
			tc.Title = str("query")
		}
	default:
		if strings.HasPrefix(name, "mcp__") {
			tc.Kind = agent.ToolMCP
			// mcp__server__tool → server › tool
			parts := strings.SplitN(strings.TrimPrefix(name, "mcp__"), "__", 2)
			tc.Title = strings.Join(parts, " › ")
		} else if d := str("description"); d != "" {
			tc.Title = d
		}
	}
	return tc
}

func firstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		return s[:i] + " …"
	}
	return s
}

func truncate(s string) string {
	if len(s) <= maxOutput {
		return s
	}
	return strings.ToValidUTF8(s[:maxOutput], "") + "\n… (output truncated)"
}
