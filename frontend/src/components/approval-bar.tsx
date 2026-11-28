import { ShieldAlertIcon } from "lucide-react"

import { agent } from "../../wailsjs/go/models"
import { Button } from "@/components/ui/button"
import { useLou } from "@/lib/store"
import { toolIcon } from "./tool-icons"

export function ApprovalBar({ approval }: { approval: agent.ApprovalRequest }) {
  const respond = useLou((s) => s.respond)
  const Icon = toolIcon(approval.tool.kind)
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
