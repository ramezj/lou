// Package agent defines lou's provider-neutral contract.
//
// Every backend (Claude Code, Codex, lou's built-in agent, ...) translates its
// own protocol into the canonical event stream defined here. The UI only ever
// sees these events, so adding a provider never requires UI changes.
//
// The model is Thread → Turn → Item:
//   - a Thread is one conversation, bound to one provider session;
//   - a Turn is one user message and everything the agent does in response;
//   - an Item is one unit of output inside a turn: a message, a block of
//     reasoning, or a tool call.
package agent

import "time"

// EventKind identifies what happened.
type EventKind string

const (
	// EventSessionStarted: the provider session is live. Carries Session.
	EventSessionStarted EventKind = "session.started"
	// EventTurnStarted: the agent began responding to a user message.
	EventTurnStarted EventKind = "turn.started"
	// EventItemStarted: a new item began. Carries Item (possibly partial).
	EventItemStarted EventKind = "item.started"
	// EventItemDelta: incremental content for an in-progress item. Carries Delta.
	// Deltas are streamed to the UI but not persisted; ItemCompleted carries
	// the full content.
	EventItemDelta EventKind = "item.delta"
	// EventItemCompleted: an item finished. Carries the final Item.
	EventItemCompleted EventKind = "item.completed"
	// EventApprovalRequested: the agent is blocked waiting for the user.
	EventApprovalRequested EventKind = "approval.requested"
	// EventApprovalResolved: a pending approval was answered.
	EventApprovalResolved EventKind = "approval.resolved"
	// EventUsage: token usage and cost information.
	EventUsage EventKind = "usage"
	// EventTurnCompleted: the turn ended (completed, interrupted or failed).
	EventTurnCompleted EventKind = "turn.completed"
	// EventError: something went wrong. Fatal errors end the session.
	EventError EventKind = "error"
)

// Event is one entry in a thread's canonical event stream.
//
// Exactly one of the payload pointers is set, depending on Kind. Providers
// leave ThreadID, Seq and Time empty; the thread manager stamps them.
type Event struct {
	ThreadID string    `json:"threadId"`
	Seq      int64     `json:"seq"`
	Time     time.Time `json:"time"`
	Kind     EventKind `json:"kind"`
	TurnID   string    `json:"turnId,omitempty"`
	ItemID   string    `json:"itemId,omitempty"`

	Session    *SessionInfo        `json:"session,omitempty"`
	Item       *Item               `json:"item,omitempty"`
	Delta      *Delta              `json:"delta,omitempty"`
	Approval   *ApprovalRequest    `json:"approval,omitempty"`
	Resolution *ApprovalResolution `json:"resolution,omitempty"`
	Usage      *Usage              `json:"usage,omitempty"`
	Turn       *TurnResult         `json:"turn,omitempty"`
	Error      *ErrorInfo          `json:"error,omitempty"`
}

// SessionInfo describes a live provider session.
type SessionInfo struct {
	// ProviderSessionID is the provider's own id, used to resume later.
	ProviderSessionID string `json:"providerSessionId"`
	Model             string `json:"model,omitempty"`
	Cwd               string `json:"cwd,omitempty"`
	PermissionMode    string `json:"permissionMode,omitempty"`
}

// ItemKind is the type of an item.
type ItemKind string

const (
	ItemMessage   ItemKind = "message"
	ItemReasoning ItemKind = "reasoning"
	ItemToolCall  ItemKind = "tool_call"
)

// Role is who authored a message item.
type Role string

const (
	RoleUser      Role = "user"
	RoleAssistant Role = "assistant"
)

// ItemStatus is the lifecycle state of an item.
type ItemStatus string

const (
	StatusInProgress ItemStatus = "in_progress"
	StatusCompleted  ItemStatus = "completed"
	StatusFailed     ItemStatus = "failed"
	StatusDeclined   ItemStatus = "declined"
)

// Item is one unit of output inside a turn.
type Item struct {
	ID     string     `json:"id"`
	Kind   ItemKind   `json:"kind"`
	Status ItemStatus `json:"status"`
	// Role is set for message items.
	Role Role `json:"role,omitempty"`
	// Text is the full text of a message or reasoning item.
	Text string `json:"text,omitempty"`
	// Tool is set for tool_call items.
	Tool *ToolCall `json:"tool,omitempty"`
}

// ToolKind groups tools so the UI can render them without knowing every
// provider's tool names.
type ToolKind string

const (
	ToolCommand    ToolKind = "command"     // run a shell command
	ToolFileChange ToolKind = "file_change" // write or edit files
	ToolRead       ToolKind = "read"        // read a file
	ToolSearch     ToolKind = "search"      // grep / glob / file search
	ToolWeb        ToolKind = "web"         // web search / fetch
	ToolMCP        ToolKind = "mcp"         // a tool from an MCP server
	ToolOther      ToolKind = "other"
)

// ToolCall describes a tool invocation.
type ToolCall struct {
	Kind ToolKind `json:"kind"`
	// Name is the provider's tool name, e.g. "Bash" or "Edit".
	Name string `json:"name"`
	// Title is a short human summary, e.g. "npm test" or "src/app.ts".
	Title string `json:"title"`
	// Input is the raw tool input as the provider sent it.
	Input map[string]any `json:"input,omitempty"`
	// Command is set for command tools.
	Command string `json:"command,omitempty"`
	// Paths lists the files a tool touches, when known.
	Paths []string `json:"paths,omitempty"`
	// Changes describes file_change tools that report their edits as
	// patches (Codex). The UI shows one diff per change.
	Changes []FileChange `json:"changes,omitempty"`
	// Output is the tool result (possibly truncated).
	Output string `json:"output,omitempty"`
	// ExitCode is set for command tools once they finish.
	ExitCode *int `json:"exitCode,omitempty"`
}

// FileChangeKind is what a change does to a file.
type FileChangeKind string

const (
	FileAdd    FileChangeKind = "add"
	FileDelete FileChangeKind = "delete"
	FileUpdate FileChangeKind = "update"
)

// FileChange is one file a tool changes.
type FileChange struct {
	Path string         `json:"path"`
	Kind FileChangeKind `json:"kind"`
	// Diff is a unified diff for updates, or the whole content for adds.
	Diff string `json:"diff,omitempty"`
	// OldText and NewText are the whole file before and after, for agents
	// that send texts instead of a diff (ACP). The UI diffs them.
	OldText string `json:"oldText,omitempty"`
	NewText string `json:"newText,omitempty"`
	// MovePath is the new path when an update also renames the file.
	MovePath string `json:"movePath,omitempty"`
}

// DeltaField says which part of an item a delta extends.
type DeltaField string

const (
	DeltaText   DeltaField = "text"   // message or reasoning text
	DeltaOutput DeltaField = "output" // tool output
)

// Delta is an incremental chunk of an item's content.
type Delta struct {
	Field DeltaField `json:"field"`
	Text  string     `json:"text"`
}

// DecisionKind is how the user answered an approval.
type DecisionKind string

const (
	DecisionAllow        DecisionKind = "allow"         // allow this one call
	DecisionAllowSession DecisionKind = "allow_session" // allow similar calls for the session
	DecisionDeny         DecisionKind = "deny"
)

// ApprovalOption is one choice offered to the user.
type ApprovalOption struct {
	Decision DecisionKind `json:"decision"`
	Label    string       `json:"label"`
}

// ApprovalRequest asks the user to allow or deny a tool call.
type ApprovalRequest struct {
	ID      string           `json:"id"`
	ItemID  string           `json:"itemId,omitempty"`
	Tool    ToolCall         `json:"tool"`
	Reason  string           `json:"reason,omitempty"`
	Options []ApprovalOption `json:"options"`
}

// Decision is the user's answer to an approval request.
type Decision struct {
	Kind DecisionKind `json:"kind"`
	// Message is an optional note to the agent, e.g. why it was denied.
	Message string `json:"message,omitempty"`
}

// ApprovalResolution records how an approval was answered.
type ApprovalResolution struct {
	ApprovalID string   `json:"approvalId"`
	Decision   Decision `json:"decision"`
}

// Usage reports tokens and cost. Fields a provider doesn't report stay zero.
type Usage struct {
	InputTokens      int64 `json:"inputTokens"`
	OutputTokens     int64 `json:"outputTokens"`
	CacheReadTokens  int64 `json:"cacheReadTokens"`
	CacheWriteTokens int64 `json:"cacheWriteTokens"`
	// CostUSD is nil when the provider doesn't report cost (e.g. subscriptions).
	CostUSD *float64 `json:"costUsd,omitempty"`
}

// TurnStatus is how a turn ended.
type TurnStatus string

const (
	TurnCompleted   TurnStatus = "completed"
	TurnInterrupted TurnStatus = "interrupted"
	TurnFailed      TurnStatus = "failed"
)

// TurnResult describes how a turn ended.
type TurnResult struct {
	Status     TurnStatus `json:"status"`
	DurationMs int64      `json:"durationMs,omitempty"`
	Error      string     `json:"error,omitempty"`
}

// ErrorInfo describes an error.
type ErrorInfo struct {
	Message string `json:"message"`
	// Fatal means the session is dead and must be restarted.
	Fatal bool `json:"fatal"`
}
