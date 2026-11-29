import { Backdrop } from "@/components/shell/backdrop"
import type { ThreadView } from "@/lib/events"
import { useLou } from "@/lib/store"
import { HomeComposer, ThreadComposer } from "./chat/composer"
import { MessageList } from "./chat/message-list"

/** The main card: the home screen (no thread open) or a thread. */
export function Chat() {
  const { selectedId, views, threads, providers } = useLou()
  const thread = threads.find((t) => t.id === selectedId)
  const view = selectedId ? views[selectedId] : undefined

  if (!thread) {
    return (
      <div className="relative flex flex-1 items-center justify-center px-6">
        <Backdrop variant="home" />
        <div className="relative w-full max-w-[720px] animate-in fade-in slide-in-from-bottom-2 duration-500">
          <HomeComposer />
        </div>
      </div>
    )
  }

  const provider = providers.find((p) => p.info.id === thread.providerId)
  const model = view?.session?.model || (thread.model !== "default" ? thread.model : "")
  return (
    <div className="relative flex min-w-0 flex-1 flex-col bg-background">
      <Backdrop variant="thread" />
      <header className="relative flex h-[52px] shrink-0 items-center gap-2 border-b border-white/8 bg-background/70 px-6 backdrop-blur-xl">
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
    <span className={`flex h-[22px] shrink-0 items-center rounded-md border border-white/8 bg-white/5 px-2 text-[11.5px] text-[#cfc7bf] ${mono ? "font-mono" : ""}`}>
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
