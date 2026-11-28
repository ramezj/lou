import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { ArrowDownIcon, BrainIcon, ChevronRightIcon, LoaderIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { ItemView, ThreadView, TurnInfo } from "@/lib/events"
import { cn } from "@/lib/utils"
import { MarkdownText } from "./markdown"
import { ToolCard } from "./tool-card"

/** How close to the bottom (px) still counts as "at the bottom". */
const STICK_THRESHOLD = 48

export function MessageList({ threadId, view }: { threadId: string; view?: ThreadView }) {
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  // Follow new output only while the user is at the bottom.
  const stick = useRef(true)
  const [showJump, setShowJump] = useState(false)

  const toBottom = useCallback(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
    stick.current = true
    setShowJump(false)
  }, [])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD
    stick.current = atBottom
    setShowJump(!atBottom)
  }

  // Whenever the content grows (streaming, new items, expanded cards),
  // keep the bottom in view if we're following.
  useLayoutEffect(() => {
    const el = content.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      if (stick.current) toBottom()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [toBottom])

  // Opening a thread starts at the bottom.
  useLayoutEffect(toBottom, [threadId, toBottom])

  // Sending a message always jumps to it.
  const last = view?.order.length ? view.items[view.order[view.order.length - 1]] : undefined
  useEffect(() => {
    if (last?.kind === "message" && last.role === "user") toBottom()
  }, [last?.id, last?.kind, last?.role, toBottom])

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto">
        <div ref={content} className="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-6">
          {view?.order.map((id, i) => {
            const item = view.items[id]
            const next = view.items[view.order[i + 1]]
            // A turn's footer goes after its last item.
            const turn = item.turnId && next?.turnId !== item.turnId ? view.turns[item.turnId] : undefined
            return (
              <Fragment key={id}>
                <ItemRow item={item} />
                {turn && turn.status !== "running" && <TurnFooter turn={turn} />}
              </Fragment>
            )
          })}
          {view?.running && last?.status !== "in_progress" && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderIcon className="size-4 animate-spin" /> Working…
            </div>
          )}
        </div>
      </div>
      {showJump && (
        <Button
          size="sm"
          variant="secondary"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-md"
          onClick={toBottom}
        >
          <ArrowDownIcon /> Jump to latest
        </Button>
      )}
    </div>
  )
}

function formatDuration(ms: number) {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

function formatTokens(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

/** "Worked for 12s · 3.1k in · 420 out · $0.0120", or why the turn ended. */
const TurnFooter = memo(function TurnFooter({ turn }: { turn: TurnInfo }) {
  const parts: string[] = []
  if (turn.status === "interrupted") parts.push("Interrupted")
  else if (turn.status === "failed") parts.push("Failed")
  if (turn.durationMs) parts.push(turn.status === "completed" ? `Worked for ${formatDuration(turn.durationMs)}` : formatDuration(turn.durationMs))
  if (turn.input || turn.output) parts.push(`${formatTokens(turn.input)} in · ${formatTokens(turn.output)} out`)
  if (turn.cost != null) parts.push(`$${turn.cost.toFixed(4)}`)
  if (parts.length === 0) return null
  return (
    <div
      className={cn(
        "-mt-2 flex items-center gap-2 text-[11px] text-muted-foreground/70 tabular-nums",
        turn.status !== "completed" && "text-amber-600/80 dark:text-amber-400/80",
      )}
    >
      <span className="h-px w-4 bg-border" />
      {parts.join(" · ")}
    </div>
  )
})

/** One item. Memoized: the reducer only replaces the item that changed, so
 * streaming re-renders just the row being streamed into. Off-screen rows
 * skip layout and paint via content-visibility. */
const ItemRow = memo(function ItemRow({ item }: { item: ItemView }) {
  return (
    <div className="[contain-intrinsic-size:auto_64px] [content-visibility:auto]">
      <ItemBody item={item} />
    </div>
  )
})

function ItemBody({ item }: { item: ItemView }) {
  if (item.kind === "message" && item.role === "user") {
    return (
      <div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl bg-secondary px-4 py-2.5 text-sm">{item.text}</div>
    )
  }
  if (item.kind === "message") {
    return <MarkdownText text={item.text ?? ""} />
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
