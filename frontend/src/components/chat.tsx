import { SparklesIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import type { ThreadView } from "@/lib/events"
import { useLou } from "@/lib/store"
import { MessageList } from "./chat/message-list"
import { PromptInput } from "./chat/prompt-input"

export function Chat() {
  const { selectedId, views, threads, providers } = useLou()
  const thread = threads.find((t) => t.id === selectedId)
  const view = selectedId ? views[selectedId] : undefined

  if (!thread) {
    return (
      <div className="flex flex-1 animate-in flex-col items-center justify-center gap-2 text-muted-foreground fade-in duration-300">
        <SparklesIcon className="size-6" />
        <p>Create a thread with the + button to start.</p>
      </div>
    )
  }

  const provider = providers.find((p) => p.info.id === thread.providerId)
  const model = view?.session?.model || (thread.model !== "default" ? thread.model : "")
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b px-5 py-3">
        <h2 key={thread.title} className="animate-in truncate font-medium fade-in duration-300">
          {thread.title}
        </h2>
        <Badge variant="secondary">{provider?.info.name ?? thread.providerId}</Badge>
        {model && <Badge variant="outline">{model}</Badge>}
        {thread.cwd && <span className="truncate font-mono text-xs text-muted-foreground">{thread.cwd}</span>}
        {view && <UsageLabel view={view} />}
      </header>
      <MessageList
        key={thread.id}
        view={view}
        empty={
          <div className="flex flex-1 animate-in flex-col items-center justify-center gap-1.5 px-6 text-center fade-in slide-in-from-bottom-2 duration-500">
            <SparklesIcon className="mb-2 size-6 text-muted-foreground" />
            <h3 className="text-lg font-medium">What should we work on?</h3>
            <p className="max-w-sm text-sm text-muted-foreground">
              {provider?.info.name ?? "The agent"} works in <span className="font-mono text-xs">{thread.cwd || "your home folder"}</span>.
              It asks before changing anything.
            </p>
          </div>
        }
      />
      <PromptInput threadId={thread.id} running={!!view?.running} canInterrupt={provider?.capabilities.interrupt ?? false} />
    </div>
  )
}

function UsageLabel({ view }: { view: ThreadView }) {
  const { input, output, cost, hasCost } = view.usage
  if (!input && !output) return null
  return (
    <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
      {input.toLocaleString()} in · {output.toLocaleString()} out{hasCost ? ` · $${cost.toFixed(4)}` : ""}
    </span>
  )
}
