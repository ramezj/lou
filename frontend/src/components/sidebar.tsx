import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  LoaderCircleIcon,
  SearchIcon,
  SettingsIcon,
  ShieldAlertIcon,
  SquarePenIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"

import { store } from "../../wailsjs/go/models"
import { AgentLogo } from "@/components/agent-logo"
import type { ThreadView } from "@/lib/events"
import { useLou } from "@/lib/store"
import { dayGroup, timeAgo } from "@/lib/time"
import { cn } from "@/lib/utils"

/* The sidebar grid, shared by every row so columns line up exactly:
 * the aside has 8px side padding and rows have 8px inner padding, so each
 * row's leading 16px glyph starts 16px from the window edge (the same line
 * as the title bar's toggle) and trailing text ends 16px from the sidebar's
 * right edge. Rows are 32px tall with a 10px gap after the glyph. */
const row = "flex h-8 w-full items-center gap-2.5 rounded-control px-2 text-left transition-colors"
const glyph = "flex size-4 shrink-0 items-center justify-center [&_svg]:size-4"

/** The inset sidebar: actions, threads by day, and agent status with the
 * settings button. Its bottom edge lines up with the main card's. */
export function Sidebar() {
  const { threads, selectedId, goHome } = useLou()
  const [query, setQuery] = useState("")
  const [searching, setSearching] = useState(false)
  const search = useRef<HTMLInputElement>(null)

  const startSearch = () => {
    setSearching(true)
    requestAnimationFrame(() => search.current?.focus())
  }

  // Ctrl/Cmd+N: new thread. Ctrl/Cmd+K: search threads.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === "n") {
        e.preventDefault()
        goHome()
      } else if (k === "k") {
        e.preventDefault()
        startSearch()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [goHome])

  const q = query.trim().toLowerCase()
  const shown = q ? threads.filter((t) => t.title.toLowerCase().includes(q) || t.cwd.toLowerCase().includes(q)) : threads

  // Threads are already newest first, so groups come out in order.
  const groups = useMemo(() => {
    const out: [string, store.Thread[]][] = []
    for (const t of shown) {
      const g = dayGroup(t.updatedAt)
      const last = out[out.length - 1]
      if (last?.[0] === g) last[1].push(t)
      else out.push([g, [t]])
    }
    return out
  }, [shown])

  const closeSearch = () => {
    setSearching(false)
    setQuery("")
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col px-2 pb-2 text-[13px] text-sidebar-foreground">
      <div className="flex flex-col gap-0.5">
        <NavRow icon={<SquarePenIcon />} label="New thread" kbd="Ctrl N" active={!selectedId} onClick={() => goHome()} />
        {searching ? (
          <div className={cn(row, "border border-line-strong bg-white/4")}>
            <span className={cn(glyph, "text-muted-foreground")}>
              <SearchIcon />
            </span>
            <input
              ref={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && closeSearch()}
              placeholder="Search threads"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
            />
            <button aria-label="Close search" onClick={closeSearch} className="text-faint hover:text-foreground">
              <XIcon className="size-3.5" />
            </button>
          </div>
        ) : (
          <NavRow icon={<SearchIcon />} label="Search" kbd="Ctrl K" onClick={startSearch} />
        )}
      </div>

      <nav className="-mx-2 mt-4 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-2">
        {shown.length === 0 && (
          <p className="px-2 text-xs text-faint">{q ? "No threads match." : "No threads yet. Start one on the right."}</p>
        )}
        {groups.map(([label, list]) => (
          <section key={label} className="flex flex-col gap-px">
            <h3 className="px-2 pb-1 text-[11px] font-medium tracking-[0.02em] text-faint">{label}</h3>
            {list.map((t) => (
              <ThreadRow key={t.id} thread={t} />
            ))}
          </section>
        ))}
      </nav>

      <SidebarFooter />
    </aside>
  )
}

function NavRow({ icon, label, kbd, active, onClick }: { icon: ReactNode; label: string; kbd?: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn(row, active ? "glass-chip font-medium text-foreground" : "text-muted-foreground hover:bg-white/5 hover:text-foreground")}
    >
      <span className={glyph}>{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {kbd && <span className="font-mono text-[11px] text-faint">{kbd}</span>}
    </button>
  )
}

type Status = "running" | "needs-you" | "idle"
const statusOf = (v?: ThreadView): Status =>
  v && Object.keys(v.approvals).length > 0 ? "needs-you" : v?.running ? "running" : "idle"

function ThreadRow({ thread: t }: { thread: store.Thread }) {
  const selected = useLou((s) => s.selectedId === t.id)
  const status = useLou((s) => statusOf(s.views[t.id]))
  const select = useLou((s) => s.select)
  const remove = useLou((s) => s.remove)

  // The leading glyph is the agent's logo, or what the thread is waiting on.
  const lead =
    status === "running" ? (
      <LoaderCircleIcon className="size-3.5! animate-spin text-reason" />
    ) : status === "needs-you" ? (
      <ShieldAlertIcon className="size-3.5! text-reason" />
    ) : (
      <AgentLogo id={t.providerId} className="size-3" />
    )

  return (
    <div
      role="button"
      tabIndex={0}
      title={t.title}
      onClick={() => void select(t.id)}
      onKeyDown={(e) => e.key === "Enter" && void select(t.id)}
      className={cn(
        row,
        "group cursor-pointer",
        selected ? "glass-chip text-foreground" : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
      )}
    >
      <span className={glyph}>{lead}</span>
      <span className="flex-1 truncate">{t.title}</span>
      <span className={cn("text-[11px] tabular-nums group-hover:hidden", status === "needs-you" ? "text-reason" : "text-faint")}>
        {status === "needs-you" ? "needs you" : timeAgo(t.updatedAt)}
      </span>
      <button
        aria-label="Delete thread"
        className="hidden text-faint transition-colors group-hover:block hover:text-destructive"
        onClick={(e) => {
          e.stopPropagation()
          void remove(t.id)
        }}
      >
        <Trash2Icon className="size-3.5" />
      </button>
    </div>
  )
}

/** Agent status as a row of logos, and the settings button beside it. Both
 * are 36px tall with the same flat border. */
function SidebarFooter() {
  // Select the stable array and filter here: a selector returning a new
  // array each time would make zustand re-render forever.
  const all = useLou((s) => s.providers)
  const providers = all.filter((p) => p.info.kind !== "dev")
  const openSettings = useLou((s) => s.openSettings)
  const ready = providers.filter((p) => p.status.available)
  const box = "flex h-9 items-center rounded-control border border-line bg-white/[0.024] transition-colors hover:bg-white/5"
  return (
    <div className="mt-2 flex gap-1.5">
      <button
        onClick={() => openSettings("agents")}
        title={providers.map((p) => `${p.info.name}: ${p.status.available ? "ready" : p.status.message || "not set up"}`).join("\n")}
        className={cn(box, "min-w-0 flex-1 gap-2.5 px-2 text-left")}
      >
        <span className="flex shrink-0 items-center gap-1.5">
          {ready.map((p) => (
            <AgentLogo key={p.info.id} id={p.info.id} />
          ))}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {ready.length} of {providers.length} agents ready
        </span>
      </button>
      <button aria-label="Settings" title="Settings (Ctrl ,)" onClick={() => openSettings()} className={cn(box, "w-9 justify-center text-muted-foreground hover:text-foreground")}>
        <SettingsIcon className="size-4" />
      </button>
    </div>
  )
}
