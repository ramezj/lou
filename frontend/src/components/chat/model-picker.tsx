import { useState } from "react"
import { BrainIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, SearchIcon } from "lucide-react"

import { main } from "../../../wailsjs/go/models"
import { AgentLogo } from "@/components/agent-logo"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { toolbarItem } from "./picker-menu"

/* Menu rows sit 4px inside the 8px popover, so their 4px corners run
 * parallel to its edge (8 - 4). */
const item = "flex w-full items-center gap-2.5 rounded-control px-2 text-left text-[13px] outline-none transition-colors"
const label = "px-2 pt-1.5 pb-1 text-[11px] font-medium tracking-[0.02em] text-faint"

/** One picker for agent and model: agents on the left, that agent's
 * models on the right. Inside a thread the agent is fixed, so only the
 * models show. */
export function ModelPicker({
  providers,
  providerId,
  model,
  onChange,
  lockAgent,
  disabled,
  side = "top",
}: {
  providers: main.ProviderView[]
  providerId: string
  model: string
  onChange: (providerId: string, model: string) => void
  lockAgent?: boolean
  disabled?: boolean
  side?: "top" | "bottom"
}) {
  const [open, setOpen] = useState(false)
  const [browsing, setBrowsing] = useState(providerId)
  const [query, setQuery] = useState("")
  const current = providers.find((p) => p.info.id === providerId)
  const currentModel = current?.models.find((m) => m.id === model)
  const shown = providers.find((p) => p.info.id === browsing) ?? current
  const agents = providers.filter((p) => p.info.kind !== "dev" || p.info.id === providerId)

  const q = query.trim().toLowerCase()
  const models = (shown?.models ?? []).filter((m) => !q || m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q))

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          setBrowsing(providerId)
          setQuery("")
        }
      }}
    >
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label="Agent and model"
          className={cn(
            toolbarItem,
            "hover:bg-white/6 disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-white/8",
          )}
        >
          {/* Brand marks fill their whole box, line icons leave ~1px around
              their stroke; a 14px mark in the 16px slot lines it up with them. */}
          <span className="flex size-4 shrink-0 items-center justify-center">
            <AgentLogo id={providerId} className="size-3.5!" />
          </span>
          <span className="text-muted-foreground">{current?.info.name ?? "Pick an agent"}</span>
          {current && (
            <>
              <span className="text-faint">/</span>
              <span className="max-w-40 truncate font-medium text-foreground">{currentModel?.name ?? "Default"}</span>
            </>
          )}
          <ChevronDownIcon className="size-3! text-faint" />
        </button>
      </PopoverTrigger>
      <PopoverContent side={side} className={cn("flex h-[340px] overflow-hidden", lockAgent ? "w-[340px]" : "w-[560px]")}>
        {!lockAgent && (
          <div className="flex w-[200px] shrink-0 flex-col gap-0.5 border-r border-line bg-white/[0.012] p-1">
            <div className={label}>Agents</div>
            {agents.map((p) => {
              const ready = p.status.available
              const active = p.info.id === shown?.info.id
              return (
                <button
                  key={p.info.id}
                  type="button"
                  onMouseEnter={() => setBrowsing(p.info.id)}
                  onFocus={() => setBrowsing(p.info.id)}
                  onClick={() => setBrowsing(p.info.id)}
                  className={cn(item, "h-8", active ? "glass-chip text-foreground" : "text-muted-foreground hover:bg-white/5")}
                >
                  <AgentLogo id={p.info.id} className={cn(!ready && "opacity-40")} />
                  <span className={cn("flex-1 truncate", active && "font-medium")}>{p.info.name}</span>
                  {ready ? (
                    active && <ChevronRightIcon className="size-3.5 text-faint" />
                  ) : (
                    <span className="text-[11px] text-faint">Set up</span>
                  )}
                </button>
              )
            })}
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col p-1">
          <div className="flex h-8 shrink-0 items-center gap-2.5 border-b border-line px-2">
            <SearchIcon className="size-3.5 shrink-0 text-faint" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint"
            />
          </div>
          <div className={label}>{shown?.info.name}</div>
          <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
            {shown && !shown.status.available ? (
              <p className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
                {shown.status.message || `${shown.info.name} isn't set up yet.`}
              </p>
            ) : (
              models.map((m) => {
                const selected = shown?.info.id === providerId && m.id === model
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (!shown) return
                      onChange(shown.info.id, m.id)
                      setOpen(false)
                    }}
                    className={cn(item, "py-1.5", selected ? "glass-chip" : "hover:bg-white/5")}
                  >
                    <AgentLogo id={shown?.info.id ?? ""} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={cn("truncate text-foreground", selected && "font-medium")}>{m.name}</span>
                      {m.description && <span className="truncate text-xs text-faint">{m.description}</span>}
                    </span>
                    {(m.efforts?.length ?? 0) > 0 && (
                      <span className="flex h-5 shrink-0 items-center gap-1 rounded-control bg-reason/10 px-1.5 text-[11px] text-reason">
                        <BrainIcon className="size-3" />
                        Effort
                      </span>
                    )}
                    <span className="flex size-4 shrink-0 items-center justify-center">{selected && <CheckIcon className="size-4" />}</span>
                  </button>
                )
              })
            )}
            {shown?.status.available && models.length === 0 && <p className="px-2 py-1.5 text-xs text-faint">No models match.</p>}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
