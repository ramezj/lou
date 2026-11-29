package acp

import "encoding/json"

// Raw types for the parts of the Agent Client Protocol (version 1) that
// lou uses. Spec: https://agentclientprotocol.com/protocol/overview

const protocolVersion = 1

type implementation struct {
	Name    string `json:"name"`
	Title   string `json:"title,omitempty"`
	Version string `json:"version"`
}

// initializeParams advertises no client capabilities: lou doesn't serve
// files or terminals, so the agent uses its own tools for both.
type initializeParams struct {
	ProtocolVersion    int            `json:"protocolVersion"`
	ClientCapabilities clientCaps     `json:"clientCapabilities"`
	ClientInfo         implementation `json:"clientInfo"`
}

type clientCaps struct {
	FS       fsCaps `json:"fs"`
	Terminal bool   `json:"terminal"`
}

type fsCaps struct {
	ReadTextFile  bool `json:"readTextFile"`
	WriteTextFile bool `json:"writeTextFile"`
}

type initializeResult struct {
	ProtocolVersion   int `json:"protocolVersion"`
	AgentCapabilities struct {
		LoadSession         bool `json:"loadSession"`
		SessionCapabilities struct {
			Resume json.RawMessage `json:"resume"`
		} `json:"sessionCapabilities"`
	} `json:"agentCapabilities"`
}

// canResume reports whether the agent can reopen a session without
// replaying it (session/resume).
func (r initializeResult) canResume() bool {
	v := string(r.AgentCapabilities.SessionCapabilities.Resume)
	return v != "" && v != "null" && v != "false"
}

// sessionParams is shared by session/new, session/load and session/resume.
type sessionParams struct {
	SessionID  string `json:"sessionId,omitempty"`
	Cwd        string `json:"cwd"`
	MCPServers []any  `json:"mcpServers"`
}

type sessionResult struct {
	SessionID string     `json:"sessionId"`
	Modes     *modeState `json:"modes"`
}

type modeState struct {
	CurrentModeID  string `json:"currentModeId"`
	AvailableModes []struct {
		ID          string `json:"id"`
		Name        string `json:"name"`
		Description string `json:"description"`
	} `json:"availableModes"`
}

type setModeParams struct {
	SessionID string `json:"sessionId"`
	ModeID    string `json:"modeId"`
}

type promptParams struct {
	SessionID string         `json:"sessionId"`
	Prompt    []contentBlock `json:"prompt"`
}

type promptResult struct {
	StopReason string `json:"stopReason"` // end_turn | max_tokens | max_turn_requests | refusal | cancelled
}

type cancelParams struct {
	SessionID string `json:"sessionId"`
}

type contentBlock struct {
	Type string `json:"type"`
	Text string `json:"text,omitempty"`
}

type updateNotification struct {
	SessionID string `json:"sessionId"`
	Update    update `json:"update"`
}

// update is a session/update payload. Which fields are set depends on
// SessionUpdate.
type update struct {
	SessionUpdate string `json:"sessionUpdate"`

	// agent_message_chunk, agent_thought_chunk, user_message_chunk
	Content   json.RawMessage `json:"content"`
	MessageID string          `json:"messageId"`

	// tool_call, tool_call_update (content is shared with chunks above,
	// as an array of tool content there)
	toolFields
}

// toolFields are a tool call's fields. In tool_call_update every field is
// optional and only the changed ones are sent.
type toolFields struct {
	ToolCallID string          `json:"toolCallId"`
	Title      *string         `json:"title"`
	Kind       *string         `json:"kind"`   // read | edit | delete | move | search | execute | think | fetch | switch_mode | other
	Status     *string         `json:"status"` // pending | in_progress | completed | failed
	RawInput   json.RawMessage `json:"rawInput"`
	RawOutput  json.RawMessage `json:"rawOutput"`
	Locations  []struct {
		Path string `json:"path"`
	} `json:"locations"`
}

// toolContent is one entry of a tool call's content.
type toolContent struct {
	Type    string        `json:"type"` // content | diff | terminal
	Content *contentBlock `json:"content"`
	Path    string        `json:"path"`
	OldText *string       `json:"oldText"`
	NewText string        `json:"newText"`
}

type permissionParams struct {
	SessionID string `json:"sessionId"`
	ToolCall  struct {
		toolFields
		Content json.RawMessage `json:"content"`
	} `json:"toolCall"`
	Options []permissionOption `json:"options"`
}

type permissionOption struct {
	OptionID string `json:"optionId"`
	Name     string `json:"name"`
	Kind     string `json:"kind"` // allow_once | allow_always | reject_once | reject_always
}

type permissionResult struct {
	Outcome permissionOutcome `json:"outcome"`
}

type permissionOutcome struct {
	Outcome  string `json:"outcome"` // selected | cancelled
	OptionID string `json:"optionId,omitempty"`
}
