import { useState } from "react"
import { CheckIcon, ChevronDownIcon, CopyIcon, RefreshCwIcon } from "lucide-react"

import { main } from "../../../wailsjs/go/models"
import { AgentLogo } from "@/components/agent-logo"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"
import { Button, Row } from "./controls"

/** The command a "not installed" message suggests, if any. */
const installCommand = (msg: string) => /install it with (.+)$/i.exec(msg)?.[1]?.trim()

export function AgentsPage() {
  const providers = useLou((s) => s.providers)
  const refresh = useLou((s) => s.refreshProviders)
  const [checking, setChecking] = useState(false)
  const [open, setOpen] = useState<string>()
  const agents = providers.filter((p) => p.info.kind !== "dev")

  return (
    <>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {agents.filter((p) => p.status.available).length} of {agents.length} ready
        </span>
        <Button
          disabled={checking}
          onClick={async () => {
            setChecking(true)
            await refresh()
            setChecking(false)
          }}
        >
          <RefreshCwIcon className={cn(checking && "animate-spin")} />
          Check again
        </Button>
      </div>
      <div className="flex flex-col gap-3">
        {agents.map((p) => (
          <AgentCard key={p.info.id} provider={p} open={open === p.info.id} onToggle={() => setOpen(open === p.info.id ? undefined : p.info.id)} />
        ))}
      </div>
    </>
  )
}

function AgentCard({ provider: p, open, onToggle }: { provider: main.ProviderView; open: boolean; onToggle: () => void }) {
  const ready = p.status.available
  const cmd = !ready ? installCommand(p.status.message ?? "") : undefined
  const models = p.models.filter((m) => m.id !== "default")
  return (
    <div className={cn("overflow-hidden rounded-surface border bg-white/[0.02]", open ? "border-line-strong" : "border-line")}>
      <button onClick={onToggle} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-control border border-line bg-white/4">
          <AgentLogo id={p.info.id} className={cn(!ready && "opacity-50")} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <span className="text-sm font-medium">{p.info.name}</span>
            <span className={cn("flex h-5 items-center gap-1.5 rounded-control px-1.5 text-[11px] font-medium", ready ? "bg-emerald-400/10 text-emerald-400" : "bg-white/5 text-muted-foreground")}>
              <span className={cn("size-1.5 rounded-full", ready ? "bg-emerald-400" : "bg-faint")} />
              {ready ? "Ready" : "Not set up"}
            </span>
          </span>
          <span className="truncate font-mono text-xs text-faint">{ready ? `version ${p.status.version || "unknown"}` : p.info.description}</span>
        </span>
        <ChevronDownIcon className={cn("size-3.5 shrink-0 text-faint transition-transform", open && "rotate-180")} />
      </button>
      {!ready && (
        <div className="flex items-center gap-1.5 px-4 pb-3 pl-[60px]">
          {cmd ? <CopyCommand command={cmd} /> : <span className="text-xs text-muted-foreground">{p.status.message}</span>}
        </div>
      )}
      {open && (
        <div className="border-t border-line [&>*+*]:border-t [&>*+*]:border-line">
          <Row label="About" className="pl-[60px]">
            <span className="max-w-80 text-right text-xs text-muted-foreground">{p.info.description}</span>
          </Row>
          {ready && (
            <Row label="Models" className="pl-[60px]">
              <span className="max-w-80 truncate text-right text-xs text-muted-foreground">
                {models.length ? models.map((m) => m.name).join(", ") : "The agent's default"}
              </span>
            </Row>
          )}
          <Row label="Permission modes" className="pl-[60px]">
            <span className="max-w-80 truncate text-right text-xs text-muted-foreground">
              {p.capabilities.permissionModes?.length ? p.capabilities.permissionModes.map((m) => m.label).join(", ") : "Learned when a thread starts"}
            </span>
          </Row>
        </div>
      )}
    </div>
  )
}

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex h-[30px] min-w-0 flex-1 items-center gap-2 rounded-control border border-line bg-black/20 px-2.5 font-mono text-xs">
      <span className="text-faint">$</span>
      <span className="min-w-0 flex-1 truncate text-foreground">{command}</span>
      <button
        aria-label="Copy command"
        onClick={() => {
          void navigator.clipboard.writeText(command).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }}
        className="text-faint transition-colors hover:text-foreground"
      >
        {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      </button>
    </div>
  )
}
