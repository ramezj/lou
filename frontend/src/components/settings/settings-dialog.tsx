import { useEffect, useState, type ComponentType, type ReactNode } from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { BotIcon, BrainIcon, DatabaseIcon, FolderGit2Icon, KeyboardIcon, PaletteIcon, SearchIcon, Settings2Icon, ShieldCheckIcon, XIcon } from "lucide-react"

import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"
import { AgentsPage } from "./agents"
import { AppearancePage } from "./appearance"
import { DataPage } from "./data"
import { GeneralPage } from "./general"
import { KeyboardPage } from "./keyboard"
import { ModelsPage } from "./models"
import { PermissionsPage } from "./permissions"
import { WorktreesPage } from "./worktrees"

export interface Page {
  id: string
  group: string
  label: string
  icon: ComponentType<{ className?: string }>
  title: string
  description: string
  /** Words that find this page from the search box. */
  keywords: string
  body: () => ReactNode
}

export const pages: Page[] = [
  {
    id: "general",
    group: "App",
    label: "General",
    icon: Settings2Icon,
    title: "General",
    description: "How lou starts and sends.",
    keywords: "send enter default agent folder",
    body: GeneralPage,
  },
  {
    id: "appearance",
    group: "App",
    label: "Appearance",
    icon: PaletteIcon,
    title: "Appearance",
    description: "Make lou look the way you like.",
    keywords: "accent colour color translucent acrylic size zoom text",
    body: AppearancePage,
  },
  {
    id: "keyboard",
    group: "App",
    label: "Keyboard",
    icon: KeyboardIcon,
    title: "Keyboard",
    description: "The shortcuts lou understands.",
    keywords: "shortcuts keys hotkeys",
    body: KeyboardPage,
  },
  {
    id: "agents",
    group: "Agents",
    label: "Agents",
    icon: BotIcon,
    title: "Agents",
    description: "The coding agents lou can drive. lou runs the CLI you installed, with its own sign-in.",
    keywords: "claude codex gemini antigravity install status version",
    body: AgentsPage,
  },
  {
    id: "models",
    group: "Agents",
    label: "Models & reasoning",
    icon: BrainIcon,
    title: "Models & reasoning",
    description: "Defaults for new threads. You can still change both from the composer.",
    keywords: "model effort reasoning thinking tokens usage default",
    body: ModelsPage,
  },
  {
    id: "permissions",
    group: "Agents",
    label: "Permissions",
    icon: ShieldCheckIcon,
    title: "Permissions",
    description: "What agents may do without asking, for new threads.",
    keywords: "approval mode bypass plan ask edits full access sandbox",
    body: PermissionsPage,
  },
  {
    id: "worktrees",
    group: "Work",
    label: "Worktrees",
    icon: FolderGit2Icon,
    title: "Worktrees",
    description: "Give a thread its own branch and folder, so it can't touch your checkout until you merge.",
    keywords: "git branch worktree local prefix",
    body: WorktreesPage,
  },
  {
    id: "data",
    group: "Work",
    label: "Data & storage",
    icon: DatabaseIcon,
    title: "Data & storage",
    description: "Everything stays on this computer. lou never sees your agents' credentials.",
    keywords: "database delete threads history storage folder",
    body: DataPage,
  },
]

/* The dialog's corner is 8px. The nav pads its rows by 4px, so their corners
 * are 8 - 4 = 4px; the page body's cards sit 32px in and keep their own 8px. */

/** Settings: a dialog over the app with a section list on the left and the
 * open page on the right. Ctrl+, opens it. Changes apply immediately. */
export function SettingsDialog() {
  const page = useLou((s) => s.settingsPage)
  const open = useLou((s) => s.openSettings)
  const close = useLou((s) => s.closeSettings)
  const [query, setQuery] = useState("")

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault()
        open()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  const q = query.trim().toLowerCase()
  const shown = q ? pages.filter((p) => `${p.label} ${p.keywords}`.toLowerCase().includes(q)) : pages
  const current = pages.find((p) => p.id === page) ?? pages[0]
  const groups = [...new Set(shown.map((p) => p.group))]

  return (
    <DialogPrimitive.Root
      open={!!page}
      onOpenChange={(o) => {
        if (!o) {
          close()
          setQuery("")
        }
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-50 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-slot="dialog-content"
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 flex h-[min(700px,calc(100vh-64px))] w-[min(940px,calc(100vw-64px))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-surface text-foreground outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98]"
        >
          <nav className="flex w-56 shrink-0 flex-col gap-4 border-r border-line bg-white/[0.015] p-1">
            <div className="flex h-8 items-center gap-2.5 rounded-control border border-line bg-white/[0.03] px-2">
              <SearchIcon className="size-3.5 shrink-0 text-faint" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search settings"
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint"
              />
            </div>
            {groups.map((g) => (
              <div key={g} className="flex flex-col gap-0.5">
                <div className="px-2 pb-1 text-[11px] font-medium tracking-[0.02em] text-faint">{g}</div>
                {shown
                  .filter((p) => p.group === g)
                  .map((p) => {
                    const on = p.id === current.id
                    return (
                      <button
                        key={p.id}
                        onClick={() => open(p.id)}
                        className={cn(
                          "flex h-8 items-center gap-2.5 rounded-control px-2 text-left text-[13px] transition-colors",
                          on ? "glass-chip font-medium text-foreground" : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
                        )}
                      >
                        <p.icon className="size-4 shrink-0" />
                        {p.label}
                      </button>
                    )
                  })}
              </div>
            ))}
            {shown.length === 0 && <p className="px-2 text-xs text-faint">Nothing matches.</p>}
            <div className="flex-1" />
            <div className="flex h-8 items-center gap-2.5 px-2 text-[13px] text-muted-foreground">
              <span className="flex-1">lou</span>
              <span className="font-mono text-[11px] text-faint">0.1.0</span>
            </div>
          </nav>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line py-4 pr-4 pl-8">
              <div className="flex flex-col gap-1 pt-1">
                <DialogPrimitive.Title className="text-lg font-medium tracking-[-0.01em]">{current.title}</DialogPrimitive.Title>
                <p className="text-[13px] text-faint">{current.description}</p>
              </div>
              <DialogPrimitive.Close aria-label="Close settings" className="flex size-7 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-white/6 hover:text-foreground">
                <XIcon className="size-4" />
              </DialogPrimitive.Close>
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pt-5 pb-8">
              <current.body />
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
