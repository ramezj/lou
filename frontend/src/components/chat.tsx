import { Badge } from "@/components/ui/badge"
import type { ThreadView } from "@/lib/events"
import { useLou } from "@/lib/store"
import { ApprovalBar } from "./approval-bar"
import { Composer } from "./composer"
import { MessageList } from "./message-list"

export function Chat() {
  const { selectedId, views, threads, providers } = useLou()
  const thread = threads.find((t) => t.id === selectedId)
  const view = selectedId ? views[selectedId] : undefined

  if (!thread) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted-foreground">
        Create a thread with the + button to start.
      </div>
    )
  }

  const provider = providers.find((p) => p.info.id === thread.providerId)
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b px-5 py-3">
        <h2 className="truncate font-medium">{thread.title}</h2>
        <Badge variant="secondary">{provider?.info.name ?? thread.providerId}</Badge>
        {(view?.session?.model || thread.model) && <Badge variant="outline">{view?.session?.model || thread.model}</Badge>}
        {thread.cwd && <span className="truncate font-mono text-xs text-muted-foreground">{thread.cwd}</span>}
        {view && <UsageLabel view={view} />}
      </header>
      <MessageList threadId={thread.id} view={view} />
      {view && Object.values(view.approvals).map((a) => <ApprovalBar key={a.id} approval={a} />)}
      {view?.error && <div className="mx-5 mb-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{view.error}</div>}
      <Composer threadId={thread.id} running={!!view?.running} canInterrupt={provider?.capabilities.interrupt ?? false} />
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
