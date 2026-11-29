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
import { useSettings } from "@/lib/settings"

/** The agent's thinking: a line that shimmers while running. It starts
 * open or closed as set in settings and then only moves when the user
 * toggles it; opening and closing it automatically made everything below
 * jump. */
export const Reasoning = memo(function Reasoning({ item }: { item: ItemView }) {
  const running = item.status === "in_progress"
  const [open, setOpen] = useState(() => useSettings.getState().thinking === "expanded")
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
      <TraceCollapsible open={open} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="text-xs whitespace-pre-wrap">{item.text}</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
})
