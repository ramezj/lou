import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** Fades and slides its children in when they first mount, if animate is
 * set. History loaded on open is not animated, only what arrives live. */
export function Appear({ animate, className, children }: { animate: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        animate && "animate-in fade-in slide-in-from-bottom-1 duration-300 ease-out motion-reduce:animate-none",
        className,
      )}
    >
      {children}
    </div>
  )
}
