import { ShieldAlertIcon } from "lucide-react"

import { agent } from "../../wailsjs/go/models"
import { Button } from "@/components/ui/button"
import { fileChangeDiffs } from "@/lib/diff"
import { useLou } from "@/lib/store"
import { DiffStat, DiffView } from "./diff-view"
import { toolIcon } from "./tool-icons"

/** Asks the user to allow or deny a tool call, showing exactly what it will
 * do: the diff for file changes, the full command for shell commands. */
export function ApprovalBar({ approval }: { approval: agent.ApprovalRequest }) {
  const respond = useLou((s) => s.respond)
  const Icon = toolIcon(approval.tool.kind)
  const diffs = fileChangeDiffs(approval.tool)
  const command = approval.tool.command

  return (
    <div className="mx-5 mb-2 overflow-hidden rounded-lg border border-amber-500/40 bg-amber-500/10 text-sm">
      <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
        <ShieldAlertIcon className="size-4 shrink-0 text-amber-500" />
        <span className="flex min-w-0 items-center gap-1.5">
          Allow <Icon className="size-3.5 shrink-0" /> <span className="font-medium">{approval.tool.name}</span>
          <span className="truncate font-mono text-xs text-muted-foreground">{approval.tool.title}</span>
          {diffs.map((d, i) => <DiffStat key={i} diff={d} />)}?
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
      {approval.reason && <p className="px-3 pb-2 text-xs text-muted-foreground">{approval.reason}</p>}
      {command && (
        <pre className="max-h-40 overflow-auto border-t border-amber-500/20 bg-background/60 px-3 py-2 font-mono text-xs whitespace-pre-wrap">
          $ {command}
        </pre>
      )}
      {diffs.map((d, i) => (
        <DiffView key={i} diff={d} className="max-h-64 border-t border-amber-500/20 bg-background/60 py-1" />
      ))}
    </div>
  )
}
