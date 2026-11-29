import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  CornerDownRightIcon,
  FolderIcon,
  LoaderCircleIcon,
  MessageSquareIcon,
  PlusIcon,
  SearchIcon,
  ShieldAlertIcon,
  SquarePenIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"

import { store } from "../../wailsjs/go/models"
import type { ThreadView } from "@/lib/events"
import { baseName } from "@/lib/language"
import { useLou } from "@/lib/store"
import { timeAgo } from "@/lib/time"
import { cn } from "@/lib/utils"

/** The inset sidebar: actions, threads, projects and agent status. It sits
 * on the window background; the main area is the card beside it. */
export function Sidebar() {
  const { threads, selectedId, providers, goHome } = useLou()
  const [query, setQuery] = useState("")
  const [searching, setSearching] = useState(false)
  const search = useRef<HTMLInputElement>(null)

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
        setSearching(true)
        requestAnimationFrame(() => search.current?.focus())
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [goHome])

  const q = query.trim().toLowerCase()
  const shown = q ? threads.filter((t) => t.title.toLowerCase().includes(q) || t.cwd.toLowerCase().includes(q)) : threads

  // Projects: threads grouped by folder, most recently active first.
  const projects = useMemo(() => {
    const byCwd = new Map<string, store.Thread[]>()
    for (const t of shown) {
      if (!t.cwd) continue
      byCwd.set(t.cwd, [...(byCwd.get(t.cwd) ?? []), t])
    }
    return [...byCwd.entries()]
  }, [shown])

  const closeSearch = () => {
    setSearching(false)
    setQuery("")
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col px-2.5 pt-1 pb-3 text-[13px] text-sidebar-foreground">
      <NavRow icon={<SquarePenIcon />} label="New thread" kbd="Ctrl N" active={!selectedId} onClick={() => goHome()} />
      {searching ? (
        <div className="flex h-8 items-center gap-2.5 rounded-control border border-white/10 bg-white/4 px-2.5">
          <SearchIcon className="size-[15px] shrink-0 text-muted-foreground" />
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
        <NavRow
          icon={<SearchIcon />}
          label="Search"
          kbd="Ctrl K"
          onClick={() => {
            setSearching(true)
            requestAnimationFrame(() => search.current?.focus())
          }}
        />
      )}

      <nav className="-mx-2.5 mt-1 min-h-0 flex-1 overflow-y-auto px-2.5">
        <SectionHeader label="Threads" action={!q && <AddButton label="New thread" onClick={() => goHome()} />} />
        {shown.length === 0 && (
          <p className="px-2.5 py-2 text-xs text-faint">{q ? "No threads match." : "No threads yet. Start one on the right."}</p>
        )}
        {shown.map((t) => (
          <ThreadRow key={t.id} thread={t} />
        ))}

        {projects.length > 0 && (
          <>
            <SectionHeader label="Projects" />
            {projects.map(([cwd, list]) => (
              <ProjectGroup key={cwd} cwd={cwd} threads={list} />
            ))}
          </>
        )}
      </nav>

      <div className="mt-2 flex flex-col gap-0.5 border-t border-white/8 pt-2.5">
        {providers
          .filter((p) => p.info.kind !== "dev")
          .map((p) => (
            <div key={p.info.id} className="flex h-7 items-center gap-2.5 px-2.5" title={p.status.message || p.info.description}>
              <span className={cn("size-[7px] shrink-0 rounded-full", p.status.available ? "bg-emerald-400" : "bg-faint")} />
              <span className="flex-1 truncate text-muted-foreground">{p.info.name}</span>
              <span className="text-[11px] text-faint">{p.status.available ? "Ready" : "Not set up"}</span>
            </div>
          ))}
      </div>
    </aside>
  )
}

function NavRow({ icon, label, kbd, active, onClick }: { icon: ReactNode; label: string; kbd?: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex h-8 w-full items-center gap-2.5 rounded-control px-2.5 text-left transition-colors hover:bg-white/5 [&_svg]:size-[15px] [&_svg]:shrink-0",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {kbd && <span className="font-mono text-[11px] text-faint">{kbd}</span>}
    </button>
  )
}

function SectionHeader({ label, action }: { label: string; action?: ReactNode }) {
  return (
    <div className="flex items-center px-2.5 pt-4 pb-1.5">
      <span className="flex-1 text-[11px] font-medium tracking-wide text-faint uppercase">{label}</span>
      {action}
    </div>
  )
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button aria-label={label} onClick={onClick} className="text-faint transition-colors hover:text-foreground">
      <PlusIcon className="size-3.5" />
    </button>
  )
}

type Status = "running" | "needs-you" | "idle"
const statusOf = (v?: ThreadView): Status =>
  v && Object.keys(v.approvals).length > 0 ? "needs-you" : v?.running ? "running" : "idle"

function ThreadRow({ thread: t, nested }: { thread: store.Thread; nested?: boolean }) {
  const selected = useLou((s) => s.selectedId === t.id)
  const status = useLou((s) => statusOf(s.views[t.id]))
  const select = useLou((s) => s.select)
  const remove = useLou((s) => s.remove)

  const icon =
    status === "running" ? (
      <LoaderCircleIcon className="animate-spin text-orange" />
    ) : status === "needs-you" ? (
      <ShieldAlertIcon className="text-orange-soft" />
    ) : nested ? (
      <CornerDownRightIcon className="text-faint" />
    ) : (
      <MessageSquareIcon />
    )

  return (
    <div
      role="button"
      tabIndex={0}
      title={t.title}
      onClick={() => void select(t.id)}
      onKeyDown={(e) => e.key === "Enter" && void select(t.id)}
      className={cn(
        "group flex h-8 cursor-pointer items-center gap-2.5 rounded-control border border-transparent px-2.5 transition-colors [&_svg]:size-[15px] [&_svg]:shrink-0",
        nested && "pl-5",
        selected ? "glass-chip text-foreground" : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
      )}
    >
      {icon}
      <span className="flex-1 truncate">{t.title}</span>
      <span className={cn("text-[11px] group-hover:hidden", status === "needs-you" ? "text-orange-soft" : "text-faint")}>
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
        <Trash2Icon className="size-3.5!" />
      </button>
    </div>
  )
}

function ProjectGroup({ cwd, threads }: { cwd: string; threads: store.Thread[] }) {
  const goHome = useLou((s) => s.goHome)
  const [open, setOpen] = useState(false)
  const visible = open ? threads : threads.slice(0, 3)
  return (
    <div className="flex flex-col">
      <button
        title={`New thread in ${cwd}`}
        onClick={() => goHome(cwd)}
        className="group flex h-8 items-center gap-2.5 rounded-control px-2.5 text-left text-foreground transition-colors hover:bg-white/5"
      >
        <FolderIcon className="size-[15px] shrink-0 text-muted-foreground" />
        <span className="flex-1 truncate">{baseName(cwd)}</span>
        <PlusIcon className="hidden size-3.5 text-faint group-hover:block" />
      </button>
      {visible.map((t) => (
        <ThreadRow key={t.id} thread={t} nested />
      ))}
      {threads.length > 3 && (
        <button onClick={() => setOpen(!open)} className="h-7 pl-11 text-left text-xs text-faint hover:text-foreground">
          {open ? "Show less" : `Show ${threads.length - 3} more`}
        </button>
      )}
    </div>
  )
}
