import { ChevronRightIcon } from "lucide-react"

import { agent } from "../../wailsjs/go/models"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { ItemView } from "@/lib/events"
import { StatusIcon, toolIcon } from "./tool-icons"

export function ToolCard({ item, tool }: { item: ItemView; tool: agent.ToolCall }) {
  const Icon = toolIcon(tool.kind)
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
