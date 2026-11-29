import { useEffect } from "react"

import { useSettings } from "./settings"

const w = window as unknown as { chrome?: { webview?: unknown }; webkit?: { messageHandlers?: unknown } }

/** True inside lou's own window, where the system backdrop (Acrylic or
 * vibrancy) can show through. A plain browser tab is always opaque. */
export const canBeTranslucent = !!(w.chrome?.webview || w.webkit?.messageHandlers)

/** Applies the appearance settings to the page: translucency, the accent
 * colour and the interface size. */
export function useApplyAppearance() {
  const { translucent, accent, textSize } = useSettings()
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle("translucent", canBeTranslucent && translucent)
    root.style.setProperty("--reason", accent)
    // Sizes are designed at 13px; zoom scales every px value with them.
    root.style.zoom = textSize === 13 ? "" : String(textSize / 13)
  }, [translucent, accent, textSize])
}
