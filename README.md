# lou

**One desktop app for every coding agent and every model.**

lou is a lightweight, native desktop client for AI coding agents. Use the
subscriptions you already have (Claude Code, Codex) side by side with any model
you can reach through an API key or a local endpoint, all in one interface.

Built with Go and [Wails](https://wails.io), with a React and
[shadcn/ui](https://ui.shadcn.com) frontend. It ships as a single small binary.

> **Status: early development.** Claude Code works end to end (streaming,
> tool approvals, interrupt, resume). More providers are on the way. Follow
> along, open issues, or help build it.

## How it works

lou supports three kinds of backend behind one provider-neutral interface:

| Type | Examples | Auth |
|---|---|---|
| **Agent CLIs** | Claude Code, Codex | The CLI's own login, so your subscriptions work. lou never touches your credentials. |
| **Built-in agent** | Anthropic, OpenAI, any OpenAI-compatible API (OpenRouter, Groq, DeepSeek, Mistral, …), local models (Ollama, LM Studio, vLLM) | API key (stored in your OS keychain) or a local URL |
| **ACP agents** *(planned)* | Agents that speak the [Agent Client Protocol](https://agentclientprotocol.com) | The agent's own |

Every provider translates its protocol into one canonical event stream
(thread → turn → item), so the UI works the same for all of them and a new
provider never needs UI changes. See [`internal/agent`](internal/agent).

## Roadmap

- [x] **Phase 0:** provider-neutral core, SQLite store, dev provider, CI
- [x] **Phase 1:** Claude Code adapter (stream-json, approvals, interrupt, resume)
- [x] **Phase 2:** chat UI: highlighted Markdown, diffs in tool cards and approvals, smooth streaming
- [ ] **Phase 3:** Codex adapter (app-server JSON-RPC)
- [ ] **Phase 4:** built-in agent for any model (API keys, local models)
- [ ] **Phase 5:** resume everywhere and first-run onboarding
- [ ] **v0.1 release**

Later: ACP support, switching provider mid-thread, side-by-side model runs, git
worktrees per thread, a diff panel and an integrated terminal.

## Development

Requirements: [Go](https://go.dev/dl/) 1.26+, [Node.js](https://nodejs.org) 22+,
and the Wails CLI:

```sh
go install github.com/wailsapp/wails/v2/cmd/wails@latest
```

On Linux you also need GTK and WebKitGTK development packages; see the
[Wails installation guide](https://wails.io/docs/gettingstarted/installation).

```sh
WAILS_DEV_ALLOWED_HOSTS=wails.localhost wails dev   # run with hot reload
wails build        # production build in build/bin
go test ./internal/...
cd frontend && npm test   # frontend unit tests
```

The Claude Code adapter is tested against recorded, sanitized transcripts in
[`internal/providers/claudecode/testdata`](internal/providers/claudecode/testdata),
replayed by a fake `claude`, so CI needs no account. To run one real
conversation against your installed `claude` (uses a little of your quota):

```sh
LOU_LIVE_CLAUDE=1 go test ./internal/providers/claudecode -run TestLive -v
```

The **Fake (dev)** provider needs no account. Ask it to "run tests" or "edit a
file" to see tool calls and approval prompts.

`WAILS_DEV_ALLOWED_HOSTS=wails.localhost` lets the app window reload fully during
development; without it, full reloads are rejected and the window goes blank.
In PowerShell: `$env:WAILS_DEV_ALLOWED_HOSTS="wails.localhost"; wails dev`.

### Layout

```
internal/agent/       canonical events and the Provider/Session interfaces
internal/providers/   one package per provider: claudecode, fake (codex and native next)
internal/store/       SQLite persistence (pure Go, no cgo)
internal/threads/     thread manager: sessions ↔ store ↔ UI
app.go                methods bound to the frontend
frontend/             React + shadcn/ui
```

## Disclaimer

lou is an independent project and is not affiliated with Anthropic, OpenAI, or
any other model provider. When you use a provider's CLI through lou, that
provider's terms apply.

## License

[MIT](LICENSE)
