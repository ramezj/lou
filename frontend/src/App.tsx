import { useCallback, useEffect, useState } from "react"

import { Chat } from "@/components/chat"
import { SettingsDialog } from "@/components/settings/settings-dialog"
import { TitleBar } from "@/components/shell/title-bar"
import { Sidebar } from "@/components/sidebar"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useApplyAppearance } from "@/lib/appearance"
import { useLou } from "@/lib/store"

const SIDEBAR = "lou.sidebar"

export default function App() {
  const init = useLou((s) => s.init)
  useApplyAppearance()
  useEffect(() => {
    void init()
  }, [init])

  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR) !== "closed"
    } catch {
      return true
    }
  })
  const toggleSidebar = useCallback(() => {
    setSidebarOpen((open) => {
      try {
        localStorage.setItem(SIDEBAR, open ? "closed" : "open")
      } catch {
        // Not remembered; fine.
      }
      return !open
    })
  }, [])

  // Ctrl/Cmd+B toggles the sidebar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [toggleSidebar])

  // The inset layout (shadcn's sidebar variant="inset"): the sidebar sits on
  // the window background and the main area is a rounded card beside it.
  return (
    <TooltipProvider>
      <div className="app-shell flex h-screen flex-col text-foreground">
        <TitleBar sidebarOpen={sidebarOpen} onToggleSidebar={toggleSidebar} />
        <div className="flex min-h-0 flex-1">
          {sidebarOpen && <Sidebar />}
          <main
            className={`relative mr-2 mb-2 flex min-w-0 flex-1 overflow-hidden main-glass rounded-surface ${sidebarOpen ? "" : "ml-2"}`}
          >
            <Chat />
          </main>
        </div>
      </div>
      <SettingsDialog />
      <Toaster position="bottom-right" />
    </TooltipProvider>
  )
}
