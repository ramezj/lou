import { BrainIcon, CheckIcon, ChevronDownIcon } from "lucide-react"

import { agent } from "../../../wailsjs/go/models"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { toolbarItem } from "./picker-menu"

/** How many of the four bars a level fills: the levels spread evenly from
 * one bar (lowest) to four (highest). */
export function barsFor(efforts: agent.Effort[], id: string): number {
  const i = efforts.findIndex((e) => e.id === id)
  if (i < 0) return 0
  if (efforts.length === 1) return 4
  return 1 + Math.round((i * 3) / (efforts.length - 1))
}

/** Four rising bars, like a signal meter, `on` of them lit. */
export function EffortBars({ on, className }: { on: number; className?: string }) {
  return (
    <span className={cn("flex h-3 shrink-0 items-end gap-0.5", className)} aria-hidden>
      {[4, 6, 9, 12].map((h, i) => (
        <span key={h} style={{ height: h }} className={cn("w-[3px] rounded-[1px]", i < on ? "bg-reason" : "bg-white/15")} />
      ))}
    </span>
  )
}

/** The composer's reasoning control. Its menu lists the levels the current
 * model reports; a model that offers none shows a dimmed pill, kept in place
 * so the toolbar doesn't shift when you switch models. */
export function ReasoningMenu({
  model,
  value,
  onChange,
  disabled,
  side = "top",
}: {
  model?: agent.Model
  /** The chosen level, or "" for the agent's default. */
  value: string
  onChange: (effort: string) => void
  disabled?: boolean
  side?: "top" | "bottom"
}) {
  const efforts = model?.efforts ?? []
  if (efforts.length === 0) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn(toolbarItem, "cursor-default text-faint")}>
            <BrainIcon />
            <span>Off</span>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">This model doesn't take a reasoning level</TooltipContent>
      </Tooltip>
    )
  }

  // "" means the agent's own default: Codex names it, Claude Code doesn't.
  const current = value || model?.defaultEffort || ""
  const chosen = efforts.find((e) => e.id === current)
  const auto = !model?.defaultEffort

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label="Reasoning"
          className={cn(
            toolbarItem,
            "text-foreground hover:bg-white/6 disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-white/8",
          )}
        >
          <BrainIcon className="text-reason" />
          <EffortBars on={chosen ? barsFor(efforts, chosen.id) : 0} />
          <span className="font-medium">{chosen?.label ?? "Auto"}</span>
          <ChevronDownIcon className="size-3! text-faint" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="start" sideOffset={10} className="flex w-[280px] flex-col gap-0.5 rounded-surface p-1">
        <DropdownMenuLabel>Reasoning</DropdownMenuLabel>
        {auto && (
          <Level label="Auto" description="Let the agent decide" bars={0} selected={!chosen} onSelect={() => onChange("")} />
        )}
        {efforts.map((e) => (
          <Level
            key={e.id}
            label={e.label}
            description={e.description}
            bars={barsFor(efforts, e.id)}
            selected={chosen?.id === e.id}
            onSelect={() => onChange(e.id === model?.defaultEffort ? "" : e.id)}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Level({
  label,
  description,
  bars,
  selected,
  onSelect,
}: {
  label: string
  description?: string
  bars: number
  selected: boolean
  onSelect: () => void
}) {
  return (
    <DropdownMenuItem onSelect={onSelect} className={cn("items-center gap-2.5 px-2 py-1.5", selected && "glass-chip")}>
      <EffortBars on={bars} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate", selected && "font-medium")}>{label}</span>
        {description && <span className="text-xs text-muted-foreground">{description}</span>}
      </span>
      <span className="flex size-4 shrink-0 items-center justify-center">{selected && <CheckIcon className="size-4" />}</span>
    </DropdownMenuItem>
  )
}
