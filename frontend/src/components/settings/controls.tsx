import type { ReactNode } from "react"
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

/* Settings controls, as designed in lou.pen. Corners follow the nesting
 * rule: a child's radius is its parent's minus the border and padding
 * between their edges, built outward from the 8px controls (the segmented
 * control holds 8px segments behind 1px of padding and a 1px border, so
 * it is 8 + 1 + 1 = 10px). */

/** A titled group of rows in one bordered card. */
export function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {icon}
        {title}
      </h3>
      <div className="flex flex-col overflow-hidden rounded-surface border border-line bg-white/[0.02] [&>*+*]:border-t [&>*+*]:border-line">
        {children}
      </div>
    </section>
  )
}

/** One setting: label and description on the left, its control on the
 * right edge. */
export function Row({ label, description, children, className }: { label: ReactNode; description?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-[52px] items-center gap-6 px-4 py-3", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[13px] text-foreground">{label}</span>
        {description && <span className="text-xs leading-snug text-faint">{description}</span>}
      </div>
      {children}
    </div>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex h-[18px] w-8 shrink-0 items-center rounded-full p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        checked ? "bg-foreground" : "bg-white/12",
      )}
    >
      <span
        className={cn(
          "size-3.5 rounded-full transition-transform",
          checked ? "translate-x-3.5 bg-background" : "translate-x-0 bg-muted-foreground",
        )}
      />
    </button>
  )
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: ReactNode; disabled?: boolean }[]
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" className="flex shrink-0 gap-px rounded-[10px] border border-line bg-white/[0.03] p-px">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex h-[26px] items-center gap-1.5 rounded-control px-2.5 text-xs transition-colors disabled:opacity-40",
              on ? "bg-white/8 font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export interface SelectOption {
  value: string
  label: string
  description?: string
  icon?: ReactNode
}

/** A select drawn like the other controls, opening a glass menu. */
export function Select({
  value,
  options,
  onChange,
  icon,
  width = "w-60",
  placeholder = "Choose",
}: {
  value: string
  options: SelectOption[]
  onChange: (v: string) => void
  icon?: ReactNode
  width?: string
  placeholder?: string
}) {
  const current = options.find((o) => o.value === value)
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-[30px] shrink-0 items-center gap-2 rounded-control border border-line bg-white/[0.03] px-2.5 text-left text-[13px] transition-colors outline-none hover:bg-white/6 focus-visible:ring-2 focus-visible:ring-ring",
            width,
          )}
        >
          {current?.icon ?? icon}
          <span className={cn("min-w-0 flex-1 truncate", !current && "text-faint")}>{current?.label ?? placeholder}</span>
          <ChevronsUpDownIcon className="size-3.5 shrink-0 text-faint" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="flex min-w-(--radix-dropdown-menu-trigger-width) flex-col gap-0.5 rounded-surface p-1">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onSelect={() => onChange(o.value)} className="items-start gap-2.5 px-2 py-1.5">
            {o.icon && <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">{o.icon}</span>}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{o.label}</span>
              {o.description && <span className="text-xs text-muted-foreground">{o.description}</span>}
            </span>
            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">{o.value === value && <CheckIcon className="size-4" />}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Button({
  children,
  onClick,
  danger,
  disabled,
}: {
  children: ReactNode
  onClick?: () => void
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex h-7 shrink-0 items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 [&_svg]:size-[13px]",
        danger
          ? "border-destructive/25 bg-destructive/8 text-destructive hover:bg-destructive/15"
          : "border-line bg-white/5 text-foreground hover:bg-white/10 [&_svg]:text-muted-foreground",
      )}
    >
      {children}
    </button>
  )
}

/** A read-only path or value in a mono field. */
export function Field({ children, width = "w-60", title }: { children: ReactNode; width?: string; title?: string }) {
  return (
    <div title={title} className={cn("flex h-[30px] shrink-0 items-center gap-2 rounded-control border border-line bg-black/20 px-2.5 font-mono text-xs text-muted-foreground", width)}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </div>
  )
}

/** A keyboard key, drawn as a small raised cap. */
export function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {keys.map((k) => (
        <kbd key={k} className="flex h-[22px] min-w-[22px] items-center justify-center rounded-control border border-b-2 border-line-strong bg-white/4 px-1.5 font-mono text-[11px] text-foreground">
          {k}
        </kbd>
      ))}
    </span>
  )
}
