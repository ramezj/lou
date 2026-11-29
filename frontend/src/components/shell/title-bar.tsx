import { PanelLeftIcon } from "lucide-react"

import { isMac, WindowControls } from "@/components/window-controls"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"

/** The window's title bar: sidebar toggle, where you are, window buttons.
 * Dragging it moves the window. */
export function TitleBar({ sidebarOpen, onToggleSidebar }: { sidebarOpen: boolean; onToggleSidebar: () => void }) {
  const thread = useLou((s) => s.threads.find((t) => t.id === s.selectedId))
  return (
    <div data-drag className="flex h-10 shrink-0 items-center select-none">
      <div className={cn("flex h-full shrink-0 items-center px-3", sidebarOpen && "w-64", isMac && "pl-20")}>
        <button
          aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          onClick={onToggleSidebar}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/6 hover:text-foreground"
        >
          <PanelLeftIcon className="size-4" />
        </button>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2 px-3 text-[13px]">
        <span className="font-semibold">lou</span>
        {thread?.cwd && (
          <>
            <span className="text-faint">/</span>
            <span className="truncate font-mono text-xs text-muted-foreground">{thread.cwd}</span>
          </>
        )}
      </div>
      <WindowControls />
    </div>
  )
}
