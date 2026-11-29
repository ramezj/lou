import { useState } from "react"
import { BugIcon, FileTextIcon, FolderIcon, GitBranchIcon, GitPullRequestIcon } from "lucide-react"

import type { ThreadView } from "@/lib/events"
import { useGitInfo } from "@/lib/git"
import { useSettings } from "@/lib/settings"
import { baseName } from "@/lib/language"
import { toolTitle } from "@/lib/tool-title"
import { useLou } from "@/lib/store"
import { HomeComposer, ThreadComposer } from "./chat/composer"
import { MessageList } from "./chat/message-list"

/** Starting points on the home screen; each fills the composer. */
const suggestions = [
  [BugIcon, "Fix a failing test", "Run the tests, find what's failing, and fix it."],
  [GitPullRequestIcon, "Review my changes", "Review my uncommitted changes and point out anything risky."],
  [FileTextIcon, "Explain this codebase", "Give me a tour of this codebase: how it's laid out and how the pieces fit."],
] as const

/** The main card: the home screen (no thread open) or a thread. */
export function Chat() {
  const { selectedId, views, threads, providers } = useLou()
  const [homeText, setHomeText] = useState("")
  const thread = threads.find((t) => t.id === selectedId)
  const view = selectedId ? views[selectedId] : undefined

  if (!thread) {
    return (
      <div className="relative flex flex-1 items-center justify-center px-6">
        <div className="flex w-full max-w-[880px] animate-in flex-col items-center gap-7 fade-in slide-in-from-bottom-2 duration-500">
          <div className="flex flex-col items-center gap-2 text-center">
            <h1 className="text-[28px] font-medium tracking-[-0.02em]">What should we build?</h1>
            <p className="text-sm text-faint">Pick an agent, point it at a folder, and describe the task.</p>
          </div>
          <div className="w-full">
            <HomeComposer text={homeText} onText={setHomeText} />
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {suggestions.map(([Icon, label, prompt]) => (
              <button
                key={label}
                onClick={() => setHomeText(prompt)}
                className="flex h-[30px] items-center gap-2 rounded-control border border-line bg-white/[0.02] px-3 text-xs text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
              >
                <Icon className="size-[13px] text-faint" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  const provider = providers.find((p) => p.info.id === thread.providerId)
  return (
    <div className="relative flex min-w-0 flex-1 flex-col">
      <ThreadHeader title={thread.title} cwd={thread.cwd} />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <MessageList
          key={thread.id}
          view={view}
          empty={
            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
              Send a message to get started.
            </div>
          }
        />
      </div>
      <div className="relative mx-auto flex w-full max-w-[760px] flex-col gap-2 px-5 pb-4">
        {view?.running && <StatusLine view={view} />}
        <ThreadComposer thread={thread} provider={provider} running={!!view?.running} />
      </div>
    </div>
  )
}

/** The thread's title, its folder, and its branch when it runs in a
 * worktree. Text starts 16px in, like the title bar above it. */
function ThreadHeader({ title, cwd }: { title: string; cwd: string }) {
  const git = useGitInfo(cwd)
  return (
    <header className="flex h-11 shrink-0 items-center gap-2.5 border-b border-line px-4">
      <h2 key={title} className="min-w-0 animate-in truncate text-[13px] font-medium fade-in duration-300">
        {title}
      </h2>
      {cwd && (
        <span className="flex h-5 shrink-0 items-center gap-1.5 rounded-control bg-white/4 px-1.5 text-[11px] text-muted-foreground" title={cwd}>
          <FolderIcon className="size-[11px] text-faint" />
          {baseName(cwd)}
        </span>
      )}
      {git.worktree && (
        <span className="flex h-5 shrink-0 items-center gap-1.5 rounded-control bg-reason/10 px-1.5 font-mono text-[11px] text-reason">
          <GitBranchIcon className="size-[11px]" />
          {git.branch}
        </span>
      )}
    </header>
  )
}

/** What the agent is doing right now, and the tokens used so far. It lines
 * up with the composer's text (24px in) and send button (14px in). */
function StatusLine({ view }: { view: ThreadView }) {
  const doing = [...view.order]
    .reverse()
    .map((id) => view.items[id])
    .find((it) => it?.tool && it.status === "in_progress")
  const showUsage = useSettings((s) => s.showUsage)
  const { input, output } = view.usage
  const tokens = showUsage ? input + output : 0
  return (
    <div className="flex h-4 items-center gap-2 pr-3.5 pl-6 text-xs">
      <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-reason" />
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {doing?.tool ? toolTitle(doing.tool, doing.status) : "Working…"}
      </span>
      {tokens > 0 && <span className="shrink-0 font-mono text-faint tabular-nums">{formatTokens(tokens)} tokens</span>}
    </div>
  )
}

const formatTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
