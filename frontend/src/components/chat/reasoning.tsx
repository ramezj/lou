import { memo, useState } from "react"
import { BrainIcon } from "lucide-react"

import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import type { ItemView } from "@/lib/events"

/** The agent's thinking. Shimmers while running, opens while it streams
 * and closes when done; if the user opens or closes it, their choice wins. */
export const Reasoning = memo(function Reasoning({ item }: { item: ItemView }) {
  const running = item.status === "in_progress"
  const [userOpen, setUserOpen] = useState<boolean>()
  const title = running ? "Thinking" : "Thought"
  const line = (
    <TraceLine status={running ? "running" : undefined}>
      <TraceIcon>
        <BrainIcon />
      </TraceIcon>
      <TraceTitle>{title}</TraceTitle>
    </TraceLine>
  )

  // Some providers (e.g. Claude Code) don't expose thinking text.
  if (!item.text?.trim()) return <Trace>{line}</Trace>

  return (
    <Trace>
      <TraceCollapsible open={userOpen ?? running} onOpenChange={setUserOpen}>
        <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="text-xs whitespace-pre-wrap">{item.text}</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
})
