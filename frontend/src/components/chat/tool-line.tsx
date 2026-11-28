import { memo } from "react"

import { agent } from "../../../wailsjs/go/models"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import { fileChangeDiffs } from "@/lib/diff"
import type { ItemView } from "@/lib/events"
import { languageForPath } from "@/lib/language"
import { toolTitle } from "@/lib/tool-title"
import { DiffBlock, DiffStat, HighlightedCode } from "./code"
import { toolIcon } from "./tool-icons"

/** One tool call as a Trace line that expands to its output or diff. */
export const ToolLine = memo(function ToolLine({ item, tool, waiting }: { item: ItemView; tool: agent.ToolCall; waiting: boolean }) {
  const diffs = fileChangeDiffs(tool)
  const created = diffs.some((d) => d.created)
  const Icon = toolIcon(tool.kind, created)
  const status = waiting ? "pending" : item.status === "in_progress" ? "running" : item.status === "failed" ? "error" : undefined

  const line = (
    <TraceLine status={status}>
      <TraceIcon>
        <Icon />
      </TraceIcon>
      <TraceTitle className={tool.kind === "command" ? "font-mono text-xs" : undefined}>
        {toolTitle(tool, item.status, waiting, created)}
      </TraceTitle>
      {diffs.map((d, i) => (
        <TraceDescription key={i}>
          <DiffStat diff={d} />
        </TraceDescription>
      ))}
      {tool.exitCode != null && tool.exitCode !== 0 && <TraceDescription className="text-destructive">exit {tool.exitCode}</TraceDescription>}
    </TraceLine>
  )

  const body = <ToolBody tool={tool} diffs={diffs} status={item.status} />
  if (!body) return <Trace>{line}</Trace>

  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="flex flex-col gap-2">{body}</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
})

function ToolBody({ tool, diffs, status }: { tool: agent.ToolCall; diffs: ReturnType<typeof fileChangeDiffs>; status: string }) {
  const parts = []
  for (const [i, d] of diffs.entries()) parts.push(<DiffBlock key={`diff-${i}`} diff={d} />)

  const output = tool.output?.trim()
  // A successful edit's output is just "file updated"; the diff says more.
  if (output && !(diffs.length > 0 && status === "completed")) {
    const language = tool.kind === "command" ? "ansi" : tool.kind === "read" ? languageForPath(tool.paths?.[0] ?? "") : ""
    parts.push(
      <HighlightedCode
        key="output"
        code={output}
        language={language}
        size="sm"
        wrap={tool.kind !== "read"}
        title={tool.kind === "command" ? `$ ${tool.command ?? tool.title}` : "output"}
        contentClassName="max-h-64"
      />,
    )
  } else if (!output && diffs.length === 0 && tool.input && Object.keys(tool.input).length > 0) {
    parts.push(
      <HighlightedCode key="input" code={JSON.stringify(tool.input, null, 2)} language="json" size="sm" title="input" contentClassName="max-h-64" />,
    )
  }
  return parts.length ? <>{parts}</> : null
}
