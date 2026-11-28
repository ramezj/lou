import { useEffect, useRef } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { BrainIcon, ChevronRightIcon, LoaderIcon } from "lucide-react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { ItemView, ThreadView } from "@/lib/events"
import { cn } from "@/lib/utils"
import { ToolCard } from "./tool-card"

export function MessageList({ view }: { view?: ThreadView }) {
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
