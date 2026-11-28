import { useEffect, useRef, useState } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import {
  BrainIcon,
  CheckIcon,
  ChevronRightIcon,
  FileEditIcon,
  FileTextIcon,
  GlobeIcon,
  LoaderIcon,
  PlugIcon,
  SearchIcon,
  SendIcon,
  ShieldAlertIcon,
  SquareIcon,
  TerminalIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react"

import { agent } from "../../wailsjs/go/models"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Textarea } from "@/components/ui/textarea"
import type { ItemView, ThreadView } from "@/lib/events"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"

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
      <Messages view={view} />
      {view && Object.values(view.approvals).map((a) => <ApprovalBar key={a.id} approval={a} />)}
      {view?.error && <div className="mx-5 mb-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{view.error}</div>}
      <Composer running={!!view?.running} canInterrupt={provider?.capabilities.interrupt ?? false} />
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

function Messages({ view }: { view?: ThreadView }) {
  const end = useRef<HTMLDivElement>(null)
  const last = view?.order.length ? view.items[view.order[view.order.length - 1]] : undefined
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [view?.order.length, last?.text, last?.tool?.output])

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-6">
        {view?.order.map((id) => <ItemRow key={id} item={view.items[id]} />)}
        {view?.running && last?.status !== "in_progress" && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderIcon className="size-4 animate-spin" /> Working…
          </div>
        )}
        <div ref={end} />
      </div>
    </div>
  )
}

function ItemRow({ item }: { item: ItemView }) {
  if (item.kind === "message" && item.role === "user") {
    return (
      <div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl bg-secondary px-4 py-2.5 text-sm">{item.text}</div>
    )
  }
  if (item.kind === "message") {
    return (
      <div className="prose-lou text-sm leading-relaxed">
        <Markdown remarkPlugins={[remarkGfm]}>{item.text ?? ""}</Markdown>
      </div>
    )
  }
  if (item.kind === "reasoning") {
    // Some providers (e.g. Claude Code) don't expose thinking text.
    if (!item.text?.trim()) {
      return (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <BrainIcon className={cn("size-3.5", item.status === "in_progress" && "animate-pulse")} />
          {item.status === "in_progress" ? "Thinking…" : "Thought"}
        </div>
      )
    }
    return (
      <Collapsible>
        <CollapsibleTrigger className="group flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ChevronRightIcon className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
          <BrainIcon className="size-3.5" />
          {item.status === "in_progress" ? "Thinking…" : "Thought"}
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-1.5 whitespace-pre-wrap border-l-2 pl-3 text-xs text-muted-foreground">
          {item.text}
        </CollapsibleContent>
      </Collapsible>
    )
  }
  if (item.kind === "tool_call" && item.tool) return <ToolCard item={item} tool={item.tool} />
  return null
}

const toolIcons: Record<string, typeof WrenchIcon> = {
  command: TerminalIcon,
  file_change: FileEditIcon,
  read: FileTextIcon,
  search: SearchIcon,
  web: GlobeIcon,
  mcp: PlugIcon,
}

function StatusIcon({ status }: { status: string }) {
  if (status === "in_progress") return <LoaderIcon className="size-3.5 animate-spin text-muted-foreground" />
  if (status === "completed") return <CheckIcon className="size-3.5 text-emerald-500" />
  return <XIcon className="size-3.5 text-destructive" />
}

function ToolCard({ item, tool }: { item: ItemView; tool: agent.ToolCall }) {
  const Icon = toolIcons[tool.kind] ?? WrenchIcon
  const input = tool.input as Record<string, unknown> | undefined
  const hasDiff = tool.kind === "file_change" && input && typeof input.old_string === "string"
  return (
    <Collapsible defaultOpen={tool.kind === "command"} className="rounded-lg border bg-card text-sm">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2 text-left">
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{tool.name}</span>
        <span className="truncate font-mono text-xs text-muted-foreground">{tool.title}</span>
        <span className="ml-auto flex items-center gap-2">
          {item.status === "declined" && <Badge variant="outline">denied</Badge>}
          {tool.exitCode != null && tool.exitCode !== 0 && <Badge variant="destructive">exit {tool.exitCode}</Badge>}
          <StatusIcon status={item.status} />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t">
        {hasDiff && (
          <pre className="overflow-x-auto px-3 py-2 font-mono text-xs">
            <span className="text-red-500">- {String(input.old_string)}</span>
            {"\n"}
            <span className="text-emerald-500">+ {String(input.new_string ?? "")}</span>
          </pre>
        )}
        {tool.command && <pre className="overflow-x-auto px-3 pt-2 font-mono text-xs text-muted-foreground">$ {tool.command}</pre>}
        {tool.output ? (
          <pre className="max-h-64 overflow-auto px-3 py-2 font-mono text-xs">{tool.output}</pre>
        ) : (
          !hasDiff && <pre className="overflow-x-auto px-3 py-2 font-mono text-xs text-muted-foreground">{JSON.stringify(tool.input, null, 2)}</pre>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

function ApprovalBar({ approval }: { approval: agent.ApprovalRequest }) {
  const respond = useLou((s) => s.respond)
  const Icon = toolIcons[approval.tool.kind] ?? WrenchIcon
  return (
    <div className="mx-5 mb-2 flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm">
      <ShieldAlertIcon className="size-4 text-amber-500" />
      <span className="flex min-w-0 items-center gap-1.5">
        Allow <Icon className="size-3.5" /> <span className="font-medium">{approval.tool.name}</span>
        <span className="truncate font-mono text-xs text-muted-foreground">{approval.tool.command || approval.tool.title}</span>?
      </span>
      <div className="ml-auto flex gap-2">
        {approval.options.map((o) => (
          <Button
            key={o.decision}
            size="sm"
            variant={o.decision === "deny" ? "outline" : o.decision === "allow" ? "default" : "secondary"}
            onClick={() => respond(approval.id, o.decision)}
          >
            {o.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

function Composer({ running, canInterrupt }: { running: boolean; canInterrupt: boolean }) {
  const { send, interrupt } = useLou()
  const [text, setText] = useState("")
  const ref = useRef<HTMLTextAreaElement>(null)

  const submit = () => {
    const t = text.trim()
    if (!t || running) return
    setText("")
    void send(t)
  }

  return (
    <div className="border-t p-3">
      <div className="mx-auto flex max-w-3xl items-end gap-2">
        <Textarea
          ref={ref}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={running ? "Working… (Stop to interrupt)" : "Message lou… (Enter to send, Shift+Enter for a new line)"}
          className={cn("max-h-48 min-h-11 resize-none")}
          rows={1}
        />
        {running && canInterrupt ? (
          <Button size="icon" variant="destructive" aria-label="Stop" onClick={() => void interrupt()}>
            <SquareIcon />
          </Button>
        ) : (
          <Button size="icon" aria-label="Send" onClick={submit} disabled={!text.trim() || running}>
            <SendIcon />
          </Button>
        )}
      </div>
    </div>
  )
}
