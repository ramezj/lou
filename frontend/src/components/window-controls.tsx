import { MinusIcon, SquareIcon, XIcon } from "lucide-react"

import { Quit, WindowMinimise, WindowToggleMaximise } from "../../wailsjs/runtime/runtime"
import { cn } from "@/lib/utils"

/** macOS keeps its own traffic lights; elsewhere the window is frameless. */
export const isMac = /Mac/i.test(navigator.userAgent)

const button =
  "flex h-full w-[46px] items-center justify-center text-muted-foreground transition-colors hover:bg-white/8 hover:text-foreground [&_svg]:size-[15px]"

/** Minimise, maximise and close, drawn by lou for the frameless window. */
export function WindowControls() {
  if (isMac) return null
  return (
    <div className="flex h-full shrink-0">
      <button aria-label="Minimise" className={button} onClick={WindowMinimise}>
        <MinusIcon />
      </button>
      <button aria-label="Maximise" className={button} onClick={WindowToggleMaximise}>
        <SquareIcon className="size-3!" />
      </button>
      <button aria-label="Close" className={cn(button, "hover:bg-red-600 hover:text-white")} onClick={Quit}>
        <XIcon />
      </button>
    </div>
  )
}
