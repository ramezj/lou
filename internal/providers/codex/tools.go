package codex

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/ramezj/lou/internal/agent"
)

// toolCall maps a Codex tool item onto lou's canonical ToolCall.
func toolCall(ci item) agent.ToolCall {
	switch ci.Type {
	case "commandExecution":
		return commandTool(ci)
	case "fileChange":
		return fileChangeTool(ci)
	case "mcpToolCall":
		tc := agent.ToolCall{Kind: agent.ToolMCP, Name: ci.Server + "." + ci.Tool, Title: ci.Server + " › " + ci.Tool, Input: object(ci.Arguments)}
		if ci.Result != nil {
			tc.Output = agent.CapOutput(contentText(ci.Result.Content))
		}
		if ci.Error != nil {
			tc.Output = ci.Error.Message
		}
		return tc
	case "webSearch":
		return agent.ToolCall{Kind: agent.ToolWeb, Name: "web_search", Title: ci.Query, Input: map[string]any{"query": ci.Query}}
	default: // dynamicToolCall
		return agent.ToolCall{Kind: agent.ToolOther, Name: ci.Tool, Title: ci.Tool, Input: object(ci.Arguments)}
	}
}

// commandTool describes a shell command. Codex runs commands through a
// shell wrapper (powershell.exe -Command "…" on Windows) and parses what
// they do into commandActions, which give a cleaner command and let reads
// and searches show as such.
func commandTool(ci item) agent.ToolCall {
	cmd := ci.Command
	if len(ci.CommandActions) == 1 && ci.CommandActions[0].Command != "" {
		cmd = ci.CommandActions[0].Command
	}
	tc := agent.ToolCall{Kind: agent.ToolCommand, Name: "shell", Command: cmd, Title: agent.FirstLine(cmd), Input: map[string]any{"command": cmd}}

	if kind, title, paths := classify(ci.CommandActions); kind != "" {
		tc.Kind, tc.Title, tc.Paths = kind, title, paths
	}
	if ci.AggregatedOutput != nil {
		tc.Output = agent.CapOutput(*ci.AggregatedOutput)
	}
	tc.ExitCode = ci.ExitCode
	return tc
}

// classify returns read or search when every action is one (e.g. `cat a.go`
// or `rg foo`), so the UI can say "Read a.go" instead of showing the
// command.
func classify(actions []commandAction) (agent.ToolKind, string, []string) {
	if len(actions) == 0 {
		return "", "", nil
	}
	reads, searches := 0, 0
	var paths []string
	for _, a := range actions {
		switch a.Type {
		case "read":
			reads++
			if a.Path != "" {
				paths = append(paths, a.Path)
			}
		case "search", "listFiles":
			searches++
		}
	}
	switch {
	case reads == len(actions) && len(paths) > 0:
		names := make([]string, len(paths))
		for i, p := range paths {
			names[i] = agent.BaseName(p)
		}
		return agent.ToolRead, strings.Join(names, ", "), paths
	case searches == len(actions):
		a := actions[0]
		title := a.Query
		if title == "" {
			title = a.Path
		}
		if title == "" {
			title = agent.FirstLine(a.Command)
		}
		return agent.ToolSearch, title, nil
	}
	return "", "", nil
}

func fileChangeTool(ci item) agent.ToolCall {
	tc := agent.ToolCall{Kind: agent.ToolFileChange, Name: "apply_patch"}
	for _, c := range ci.Changes {
		fc := agent.FileChange{Path: c.Path, Kind: agent.FileChangeKind(c.Kind.Type), Diff: c.Diff}
		if c.Kind.MovePath != nil {
			fc.MovePath = *c.Kind.MovePath
		}
		tc.Changes = append(tc.Changes, fc)
		tc.Paths = append(tc.Paths, c.Path)
	}
	switch len(tc.Paths) {
	case 0:
		tc.Title = "Edit files"
	case 1:
		tc.Title = agent.BaseName(tc.Paths[0])
	default:
		tc.Title = fmt.Sprintf("%s and %d more", agent.BaseName(tc.Paths[0]), len(tc.Paths)-1)
	}
	return tc
}

func object(raw json.RawMessage) map[string]any {
	var m map[string]any
	if json.Unmarshal(raw, &m) != nil {
		return nil
	}
	return m
}

// contentText joins the text parts of an MCP tool result.
func contentText(parts []json.RawMessage) string {
	var b strings.Builder
	for _, p := range parts {
		var c struct {
			Type string `json:"type"`
			Text string `json:"text"`
		}
		if json.Unmarshal(p, &c) == nil && c.Type == "text" {
			if b.Len() > 0 {
				b.WriteString("\n")
			}
			b.WriteString(c.Text)
		}
	}
	return b.String()
}
