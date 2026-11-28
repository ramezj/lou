import { useEffect } from "react"

import { Chat } from "@/components/chat"
import { Sidebar } from "@/components/sidebar"
import { WindowControls } from "@/components/window-controls"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useLou } from "@/lib/store"

export default function App() {
  const init = useLou((s) => s.init)
  useEffect(() => {
    void init()
  }, [init])

  return (
    <TooltipProvider>
      <div className="app-shell flex h-screen text-foreground">
        <Sidebar />
        <Chat />
      </div>
      <WindowControls />
      <Toaster position="bottom-right" />
    </TooltipProvider>
  )
}
