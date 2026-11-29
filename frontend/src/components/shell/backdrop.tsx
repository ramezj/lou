import { useState } from "react"

import fog from "@/assets/backdrop-fog.webp"
import { cn } from "@/lib/utils"

/** The dithered San Francisco fog behind the main area (designed in
 * lou.pen and pre-rendered, so it costs nothing while you work).
 *
 * "home" shows the whole scene, with the Golden Gate towers framing the
 * composer. "thread" keeps the top dark for reading and lets the bridge
 * glow in behind the composer at the bottom.
 *
 * The image is sized from the card, so both towers stay in view at any
 * window size, and always tall enough to cover it. */
export function Backdrop({ variant }: { variant: "home" | "thread" }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden [container-type:size]" aria-hidden>
      <img
        src={fog}
        alt=""
        draggable={false}
        onLoad={() => setLoaded(true)}
        className={cn(
          "backdrop-img absolute left-1/2 max-w-none transition-opacity duration-700",
          variant === "home" ? "top-0" : "top-[39cqh]",
          loaded ? "opacity-100" : "opacity-0",
        )}
        style={{
          width: "max(187cqw, 252cqh)",
          // Centre on the gap between the two towers.
          transform: variant === "home" ? "translate(-52.8%, -6.4%)" : "translateX(-52.8%)",
        }}
      />
      {variant === "thread" && (
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, #0b0a0a 0%, #0b0a0a 46%, rgb(11 10 10 / 85%) 66%, rgb(11 10 10 / 35%) 100%)",
          }}
        />
      )}
    </div>
  )
}
