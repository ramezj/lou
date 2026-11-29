package codex

import "encoding/json"

// Raw types for the parts of Codex's app-server protocol (v2) that lou
// uses. Generate the full schema with `codex app-server generate-ts`.

type clientInfo struct {
	Name    string `json:"name"`
	Title   string `json:"title"`
	Version string `json:"version"`
}

type initializeParams struct {
	ClientInfo   clientInfo `json:"clientInfo"`
	Capabilities struct {
		ExperimentalAPI    bool `json:"experimentalApi"`
		RequestAttestation bool `json:"requestAttestation"`
	} `json:"capabilities"`
}

// threadParams is shared by thread/start and thread/resume.
type threadParams struct {
	ThreadID       string `json:"threadId,omitempty"`
	Model          string `json:"model,omitempty"`
	Cwd            string `json:"cwd,omitempty"`
	ApprovalPolicy string `json:"approvalPolicy,omitempty"`
	Sandbox        string `json:"sandbox,omitempty"`
}

type threadResponse struct {
	Thread struct {
		ID string `json:"id"`
	} `json:"thread"`
	Model string `json:"model"`
	Cwd   string `json:"cwd"`
}

type userInput struct {
	Type         string `json:"type"`
	Text         string `json:"text"`
	TextElements []any  `json:"text_elements"`
}

type turnStartParams struct {
	ThreadID string      `json:"threadId"`
	Input    []userInput `json:"input"`
	// Effort overrides the reasoning effort for this turn and later ones.
	Effort string `json:"effort,omitempty"`
}

type turnResponse struct {
	Turn turn `json:"turn"`
}

type turnInterruptParams struct {
	ThreadID string `json:"threadId"`
	TurnID   string `json:"turnId"`
}

type turn struct {
	ID         string `json:"id"`
	Status     string `json:"status"` // completed | interrupted | failed | inProgress
	DurationMs *int64 `json:"durationMs"`
	Error      *struct {
		Message string `json:"message"`
	} `json:"error"`
}

type turnNotification struct {
	ThreadID string `json:"threadId"`
	Turn     turn   `json:"turn"`
}

type itemNotification struct {
	ThreadID string `json:"threadId"`
	TurnID   string `json:"turnId"`
	Item     item   `json:"item"`
}

type deltaNotification struct {
	ItemID string `json:"itemId"`
	Delta  string `json:"delta"`
}

// item is a ThreadItem. Only the fields lou reads are listed; which ones
// are set depends on Type.
type item struct {
	Type string `json:"type"`
	ID   string `json:"id"`

	// agentMessage, plan
	Text string `json:"text"`

	// reasoning
	Summary []string `json:"summary"`
	Content []string `json:"content"`

	// commandExecution
	Command          string          `json:"command"`
	CommandActions   []commandAction `json:"commandActions"`
	AggregatedOutput *string         `json:"aggregatedOutput"`
	ExitCode         *int            `json:"exitCode"`

	// commandExecution, fileChange, mcpToolCall, dynamicToolCall
	Status string `json:"status"`

	// fileChange
	Changes []fileUpdateChange `json:"changes"`

	// mcpToolCall, dynamicToolCall
	Server    string          `json:"server"`
	Tool      string          `json:"tool"`
	Arguments json.RawMessage `json:"arguments"`
	Result    *struct {
		Content []json.RawMessage `json:"content"`
	} `json:"result"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`

	// webSearch
	Query string `json:"query"`
}

type commandAction struct {
	Type    string `json:"type"` // read | listFiles | search | unknown
	Command string `json:"command"`
	Path    string `json:"path"`
	Name    string `json:"name"`
	Query   string `json:"query"`
}

type fileUpdateChange struct {
	Path string `json:"path"`
	Kind struct {
		Type     string  `json:"type"` // add | delete | update
		MovePath *string `json:"move_path"`
	} `json:"kind"`
	Diff string `json:"diff"`
}

type approvalParams struct {
	ItemID  string  `json:"itemId"`
	Reason  *string `json:"reason"`
	Command *string `json:"command"`
}

type approvalResponse struct {
	Decision string `json:"decision"` // accept | acceptForSession | decline | cancel
}

type tokenUsageNotification struct {
	TokenUsage struct {
		Last tokenBreakdown `json:"last"`
	} `json:"tokenUsage"`
}

type tokenBreakdown struct {
	InputTokens           int64 `json:"inputTokens"`
	CachedInputTokens     int64 `json:"cachedInputTokens"`
	CacheWriteInputTokens int64 `json:"cacheWriteInputTokens"`
	OutputTokens          int64 `json:"outputTokens"`
}

type errorNotification struct {
	Error struct {
		Message string `json:"message"`
	} `json:"error"`
	WillRetry bool `json:"willRetry"`
}

type modelListResponse struct {
	Data []struct {
		ID          string `json:"id"`
		DisplayName string `json:"displayName"`
		Description string `json:"description"`
		Hidden      bool   `json:"hidden"`
		IsDefault   bool   `json:"isDefault"`

		SupportedReasoningEfforts []struct {
			ReasoningEffort string `json:"reasoningEffort"`
			Description     string `json:"description"`
		} `json:"supportedReasoningEfforts"`
		DefaultReasoningEffort string `json:"defaultReasoningEffort"`
	} `json:"data"`
}
