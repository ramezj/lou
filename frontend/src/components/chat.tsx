import { useState } from "react"
import { BugIcon, FileTextIcon, GitPullRequestIcon } from "lucide-react"

import type { ThreadView } from "@/lib/events"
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
        <div className="flex w-full max-w-[720px] animate-in flex-col items-center gap-7 fade-in slide-in-from-bottom-2 duration-500">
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
  const model = view?.session?.model || (thread.model !== "default" ? thread.model : "")
  return (
    <div className="relative flex min-w-0 flex-1 flex-col">
      <header className="relative flex h-[52px] shrink-0 items-center gap-2 border-b border-white/7 bg-white/2 px-6 backdrop-blur-xl">
        <h2 key={thread.title} className="animate-in truncate text-sm font-medium fade-in duration-300">
          {thread.title}
        </h2>
        <Chip>{provider?.info.name ?? thread.providerId}</Chip>
        {model && <Chip mono>{model}</Chip>}
        {view && <UsageLabel view={view} />}
      </header>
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
      <div className="relative mx-auto w-full max-w-[760px] px-5 pb-5">
        <ThreadComposer thread={thread} provider={provider} running={!!view?.running} />
      </div>
    </div>
  )
}

function Chip({ children, mono }: { children: React.ReactNode; mono?: boolean }) {
  return (
    <span className={`flex h-[22px] shrink-0 items-center rounded-md border border-white/8 bg-white/5 px-2 text-[11.5px] text-[#cdcdd1] ${mono ? "font-mono" : ""}`}>
      {children}
    </span>
  )
}

function UsageLabel({ view }: { view: ThreadView }) {
  const { input, output, cost, hasCost } = view.usage
  if (!input && !output) return null
  return (
    <span className="ml-auto shrink-0 font-mono text-[11.5px] text-faint tabular-nums">
      {input.toLocaleString()} in · {output.toLocaleString()} out{hasCost ? ` · $${cost.toFixed(2)}` : ""}
    </span>
  )
}
