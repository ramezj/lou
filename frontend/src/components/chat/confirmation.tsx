import { ShieldQuestionIcon } from "lucide-react"

import { agent } from "../../../wailsjs/go/models"
import { Button } from "@/components/ui/button"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { fileChangeDiffs } from "@/lib/diff"
import { baseName } from "@/lib/language"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"
import { DiffBlock, HighlightedCode } from "./code"
import { toolIcon } from "./tool-icons"

function question(tool: agent.ToolCall, created: boolean) {
  if (tool.kind === "command") return "Run this command?"
  if (tool.kind === "file_change") return `${created ? "Create" : "Edit"} ${baseName(tool.paths?.[0] ?? tool.title)}?`
  return `Allow ${tool.name}?`
}

/** The AI Elements Confirmation pattern: approve or deny a tool before it
 * runs, with a preview of exactly what it will do. */
export function Confirmation({ approval }: { approval: agent.ApprovalRequest }) {
  const respond = useLou((s) => s.respond)
  const diffs = fileChangeDiffs(approval.tool)
  const created = diffs.some((d) => d.created)
  const Icon = toolIcon(approval.tool.kind, created)
  const command = approval.tool.command

  return (
    <div className="flex animate-in flex-col gap-2 fade-in slide-in-from-bottom-2 duration-300 ease-out motion-reduce:animate-none">
      <Item variant="outline" size="sm" className="approval-glass rounded-surface">
        <ItemMedia variant="icon" className="border-orange-soft/30 bg-orange/10 text-orange-soft">
          <ShieldQuestionIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="flex items-center gap-1.5">
            <Icon className="size-3.5 text-muted-foreground" />
            {question(approval.tool, created)}
          </ItemTitle>
          <ItemDescription>{approval.reason || `${approval.tool.name} needs your permission.`}</ItemDescription>
        </ItemContent>
        <ItemActions>
          {approval.options.map((o) => (
            <Button
              key={o.decision}
              size="sm"
              variant={o.decision === "allow" ? "default" : "outline"}
              className={
                o.decision === "allow"
                  ? "solid-action rounded-control px-3.5 font-semibold"
                  : cn("rounded-control border-white/10 bg-white/4 hover:bg-white/8", o.decision === "deny" && "text-[#f2a497]")
              }
              onClick={() => respond(approval.id, o.decision)}
            >
              {o.label}
            </Button>
          ))}
        </ItemActions>
      </Item>
      {command && <HighlightedCode code={command} language="bash" size="sm" wrap title="command" contentClassName="max-h-40" />}
      {diffs.map((d, i) => (
        <DiffBlock key={i} diff={d} />
      ))}
    </div>
  )
}
