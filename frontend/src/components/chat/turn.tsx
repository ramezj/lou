import { memo, useCallback, useState } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"

import { agent } from "../../../wailsjs/go/models"
import { ClipboardSetText } from "../../../wailsjs/runtime/runtime"
import { Button } from "@/components/ui/button"
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"
import type { ItemView, TurnInfo } from "@/lib/events"
import { cn } from "@/lib/utils"
import { Appear } from "./appear"
import { Confirmation } from "./confirmation"
import { MarkdownText } from "./markdown"
import { Reasoning } from "./reasoning"
import { ToolLine } from "./tool-line"

/** Everything the agent did in one turn, as one AI Elements Message: its
 * thinking and tool calls as Trace lines, its text as streamed Markdown,
 * any pending approvals inline under the tool they're for, and a footer. */
export function AssistantTurn({
  ids,
  items,
  turn,
  approvals,
  isNew,
}: {
  ids: string[]
  items: Record<string, ItemView>
  turn?: TurnInfo
  approvals: agent.ApprovalRequest[]
  isNew: (id: string) => boolean
}) {
  const byItem = new Map(approvals.map((a) => [a.itemId, a]))
  const orphans = approvals.filter((a) => !a.itemId || !ids.includes(a.itemId))
  const messages = ids.map((id) => items[id]).filter((i) => i?.kind === "message")
  const text = messages.map((i) => i.text ?? "").join("\n\n")

  // The footer waits until a live reply has finished revealing, so it
  // doesn't appear under text that is still fading in.
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set())
  const markSettled = useCallback((id: string) => setSettled((s) => new Set(s).add(id)), [])
  const lastMessage = messages[messages.length - 1]
  const revealed = !lastMessage || !isNew(lastMessage.id) || settled.has(lastMessage.id)

  return (
    <Message>
      <MessageContent className="gap-3">
        {ids.map((id) => {
          const item = items[id]
          if (!item) return null
          if (item.kind === "message") {
            return (
              <MarkdownText key={id} id={id} text={item.text ?? ""} streaming={item.status === "in_progress"} onSettled={markSettled} />
            )
          }
          const approval = byItem.get(id)
          return (
            <Appear key={id} animate={isNew(id)} className="flex flex-col gap-2">
              {item.kind === "reasoning" && <Reasoning item={item} />}
              {item.kind === "tool_call" && item.tool && <ToolLine item={item} tool={item.tool} waiting={!!approval} />}
              {approval && <Confirmation approval={approval} />}
            </Appear>
          )
        })}
        {orphans.map((a) => (
          <Confirmation key={a.id} approval={a} />
        ))}
        {turn && turn.status !== "running" && revealed && <TurnFooter turn={turn} text={text} animate={isNew(ids[ids.length - 1])} />}
      </MessageContent>
    </Message>
  )
}

function formatDuration(ms: number) {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

function formatTokens(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

/** "Worked for 12s · 3.1k in · 420 out · $0.0120" plus a copy button. */
const TurnFooter = memo(function TurnFooter({ turn, text, animate }: { turn: TurnInfo; text: string; animate: boolean }) {
  const [copied, setCopied] = useState(false)
  const parts: string[] = []
  if (turn.status === "interrupted") parts.push("Interrupted")
  else if (turn.status === "failed") parts.push("Failed")
  if (turn.durationMs) parts.push(turn.status === "completed" ? `Worked for ${formatDuration(turn.durationMs)}` : formatDuration(turn.durationMs))
  if (turn.input || turn.output) parts.push(`${formatTokens(turn.input)} in · ${formatTokens(turn.output)} out`)
  if (turn.cost != null) parts.push(`$${turn.cost.toFixed(4)}`)

  const copy = async () => {
    if (text && (await ClipboardSetText(text))) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }
  }

  return (
    <MessageFooter
      className={cn(
        "gap-1 px-0 font-normal tabular-nums",
        animate && "animate-in fade-in duration-500 motion-reduce:animate-none",
        turn.status !== "completed" && "text-amber-600 dark:text-amber-400",
      )}
    >
      {text && (
        <Button variant="ghost" size="icon-xs" aria-label={copied ? "Copied" : "Copy reply"} onClick={copy} className="-ml-1.5">
          {copied ? <CheckIcon className="animate-in zoom-in-50 duration-150" /> : <CopyIcon />}
        </Button>
      )}
      <span className="text-muted-foreground/80">{parts.join(" · ")}</span>
    </MessageFooter>
  )
})
