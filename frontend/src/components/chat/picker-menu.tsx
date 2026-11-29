import type { ReactNode } from "react"
import {
  CheckIcon,
  ChevronDownIcon,
  CpuIcon,
  FeatherIcon,
  FilePenIcon,
  ListChecksIcon,
  ShieldCheckIcon,
  ShieldIcon,
  ShieldOffIcon,
  SparklesIcon,
  WandSparklesIcon,
  ZapIcon,
} from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

export interface PickerOption {
  value: string
  label: string
  description?: string
  icon?: ReactNode
  /** Shown on the right instead of the check, e.g. "Set up". */
  meta?: ReactNode
  disabled?: boolean
  /** Set apart and tinted red (e.g. bypassing permissions). */
  danger?: boolean
}

/** A toolbar button that opens a frosted glass menu of options, each with
 * a description. Items use shadcn's own menu style; the chosen one has a check. */
export function PickerMenu({
  title,
  icon,
  value,
  options,
  onChange,
  side = "top",
  align = "start",
  disabled,
  locked,
  triggerClassName,
}: {
  title: string
  icon: ReactNode
  value: string
  options: PickerOption[]
  onChange?: (value: string) => void
  side?: "top" | "bottom"
  align?: "start" | "end"
  disabled?: boolean
  /** Show the current value without a menu (it can't change here). */
  locked?: boolean
  triggerClassName?: string
}) {
  const current = options.find((o) => o.value === value) ?? options[0]
  const label = (
    <>
      {icon}
      <span className="max-w-40 truncate">{current?.label ?? title}</span>
    </>
  )
  if (locked || options.length < 2) {
    return <span className={cn(toolbarItem, "cursor-default", triggerClassName)}>{label}</span>
  }

  const safe = options.filter((o) => !o.danger)
  const danger = options.filter((o) => o.danger)

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={title}
          className={cn(
            toolbarItem,
            "hover:bg-white/6 hover:text-foreground disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-white/8 data-[state=open]:text-foreground",
            triggerClassName,
          )}
        >
          {label}
          <ChevronDownIcon className="size-3! opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={align} sideOffset={10} className="flex w-[300px] flex-col gap-0.5 rounded-surface p-1">
        <DropdownMenuLabel>{title}</DropdownMenuLabel>
        {safe.map((o) => (
          <PickerItem key={o.value} option={o} selected={o.value === current?.value} onSelect={() => onChange?.(o.value)} />
        ))}
        {danger.length > 0 && <DropdownMenuSeparator />}
        {danger.map((o) => (
          <PickerItem key={o.value} option={o} selected={o.value === current?.value} onSelect={() => onChange?.(o.value)} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PickerItem({ option: o, selected, onSelect }: { option: PickerOption; selected: boolean; onSelect: () => void }) {
  return (
    <DropdownMenuItem
      disabled={o.disabled}
      variant={o.danger ? "destructive" : "default"}
      onSelect={onSelect}
      className="items-start gap-2.5 px-2 py-1.5"
    >
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-4">{o.icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{o.label}</span>
        {o.description && (
          <span className="text-xs text-muted-foreground group-focus/dropdown-menu-item:text-muted-foreground">{o.description}</span>
        )}
      </span>
      {o.meta ?? (selected && <CheckIcon className="mt-0.5 size-4 shrink-0" />)}
    </DropdownMenuItem>
  )
}

/** A status dot for the agent picker. */
export function StatusDot({ ok }: { ok: boolean }) {
  return <span className={cn("size-[7px] rounded-full", ok ? "bg-emerald-400" : "bg-faint")} />
}

export const toolbarItem =
  "flex h-7 shrink-0 items-center gap-1.5 rounded-control px-2 text-[12.5px] text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0"

export function modelIcon(id: string): ReactNode {
  if (/opus/i.test(id)) return <SparklesIcon />
  if (/sonnet/i.test(id)) return <ZapIcon />
  if (/haiku/i.test(id)) return <FeatherIcon />
  if (id === "default") return <WandSparklesIcon />
  return <CpuIcon />
}

export function modeIcon(id: string): ReactNode {
  switch (id) {
    case "default": // Claude Code
    case "untrusted": // Codex
      return <ShieldCheckIcon />
    case "acceptEdits":
    case "auto":
    case "autoEdit": // Gemini
    case "auto_edit":
      return <FilePenIcon />
    case "plan":
    case "read-only":
      return <ListChecksIcon />
    case "bypassPermissions":
    case "full-access":
    case "yolo": // Gemini
      return <ShieldOffIcon />
  }
  return <ShieldIcon />
}
