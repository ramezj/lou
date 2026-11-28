package claudecode

import "encoding/json"

// Raw types for Claude Code's stream-json protocol
// (claude -p --input-format stream-json --output-format stream-json).
//
// The protocol is only partly documented and changes between releases, so
// these types are deliberately minimal and lenient: unknown fields are
// ignored, and unknown message types are skipped by the translator.

// message is one line from claude's stdout.
type message struct {
	Type    string `json:"type"`
	Subtype string `json:"subtype"`

	// system/init
	SessionID      string `json:"session_id"`
	Model          string `json:"model"`
	Cwd            string `json:"cwd"`
	PermissionMode string `json:"permissionMode"`

	// stream_event: a raw Anthropic streaming event.
	Event           *streamEvent `json:"event"`
	ParentToolUseID *string      `json:"parent_tool_use_id"`

	// assistant / user: a complete content block (or tool results).
	Message *apiMessage `json:"message"`

	// control_request / control_response
	RequestID string          `json:"request_id"`
	Request   json.RawMessage `json:"request"`
	Response  json.RawMessage `json:"response"`

	// result
	IsError        bool     `json:"is_error"`
	Result         string   `json:"result"`
	Errors         []string `json:"errors"`
	TotalCostUSD   *float64 `json:"total_cost_usd"`
	Usage          *usage   `json:"usage"`
	DurationMs     int64    `json:"duration_ms"`
	TerminalReason string   `json:"terminal_reason"`
}

type streamEvent struct {
	Type         string        `json:"type"`
	Index        int           `json:"index"`
	ContentBlock *contentBlock `json:"content_block"`
	Delta        *blockDelta   `json:"delta"`
}

type blockDelta struct {
	Type     string `json:"type"`
	Text     string `json:"text"`
	Thinking string `json:"thinking"`
}

type apiMessage struct {
	ID      string          `json:"id"`
	Role    string          `json:"role"`
	Content json.RawMessage `json:"content"` // a string or []contentBlock
}

// blocks returns the message content as blocks. String content (used for
// plain user text) yields nil.
func (m *apiMessage) blocks() []contentBlock {
	if m == nil || len(m.Content) == 0 || m.Content[0] != '[' {
		return nil
	}
	var bs []contentBlock
	if err := json.Unmarshal(m.Content, &bs); err != nil {
		return nil
	}
	return bs
}

type contentBlock struct {
	Type string `json:"type"` // text | thinking | tool_use | tool_result

	Text     string `json:"text"`
	Thinking string `json:"thinking"`

	// tool_use
	ID    string         `json:"id"`
	Name  string         `json:"name"`
	Input map[string]any `json:"input"`

	// tool_result
	ToolUseID string          `json:"tool_use_id"`
	Content   json.RawMessage `json:"content"` // a string or []{type,text}
	IsError   bool            `json:"is_error"`
}

// resultText flattens tool_result content to text.
func (b contentBlock) resultText() string {
	if len(b.Content) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(b.Content, &s) == nil {
		return s
	}
	var parts []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal(b.Content, &parts) == nil {
		out := ""
		for _, p := range parts {
			if p.Type == "text" {
				out += p.Text
			}
		}
		return out
	}
	return string(b.Content)
}

type usage struct {
	InputTokens              int64 `json:"input_tokens"`
	OutputTokens             int64 `json:"output_tokens"`
	CacheReadInputTokens     int64 `json:"cache_read_input_tokens"`
	CacheCreationInputTokens int64 `json:"cache_creation_input_tokens"`
}

// controlRequest is the body of a control_request sent by claude.
type controlRequest struct {
	Subtype string `json:"subtype"`

	// can_use_tool
	ToolName              string          `json:"tool_name"`
	DisplayName           string          `json:"display_name"`
	Description           string          `json:"description"`
	Input                 map[string]any  `json:"input"`
	PermissionSuggestions json.RawMessage `json:"permission_suggestions"`
	ToolUseID             string          `json:"tool_use_id"`
	DecisionReason        string          `json:"decision_reason"`
}

// Outgoing messages (written to claude's stdin).

type userInput struct {
	Type    string      `json:"type"` // "user"
	Message userMessage `json:"message"`
}

type userMessage struct {
	Role    string `json:"role"` // "user"
	Content string `json:"content"`
}

type outControlRequest struct {
	Type      string `json:"type"` // "control_request"
	RequestID string `json:"request_id"`
	Request   any    `json:"request"`
}

type outControlResponse struct {
	Type     string          `json:"type"` // "control_response"
	Response controlResponse `json:"response"`
}

type controlResponse struct {
	Subtype   string `json:"subtype"` // "success" | "error"
	RequestID string `json:"request_id"`
	Response  any    `json:"response,omitempty"`
	Error     string `json:"error,omitempty"`
}

// permissionResult is the answer to a can_use_tool request.
type permissionResult struct {
	Behavior           string          `json:"behavior"` // "allow" | "deny"
	UpdatedInput       map[string]any  `json:"updatedInput,omitempty"`
	UpdatedPermissions json.RawMessage `json:"updatedPermissions,omitempty"`
	Message            string          `json:"message,omitempty"`
}
