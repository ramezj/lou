// Paces streamed text so it appears at an even rate.
//
// Models deliver text in bursts: nothing for 100 ms, then 80 characters at
// once. Rendering bursts as they arrive makes whole lines pop in. Instead the
// reveal works through the backlog over a short window: slowly when only a
// little is buffered, faster when a lot is, and never ahead of the stream.

import { useEffect, useRef, useState } from "react"

/** The backlog is revealed over about this many ms while streaming… */
const STREAM_WINDOW_MS = 250
/** …and faster once the stream has finished, to catch up. */
const FINISH_WINDOW_MS = 120
/** The slowest reveal, in characters per ms (≈ 45 chars/s). */
const MIN_RATE = 0.045
/** Snap forward to the end of a word if it's at most this far away. */
const WORD_SNAP = 16

/** How many characters of text to show after dtMs, given shown so far. */
export function nextReveal(shown: number, text: string, dtMs: number, finishing: boolean): number {
  const backlog = text.length - shown
  if (backlog <= 0) return text.length
  const rate = Math.max(MIN_RATE, backlog / (finishing ? FINISH_WINDOW_MS : STREAM_WINDOW_MS))
  let next = shown + Math.max(1, Math.round(rate * dtMs))
  if (next >= text.length) return text.length
  // End on a word boundary, so words appear whole rather than letter by letter.
  const rest = text.slice(next, next + WORD_SNAP + 1)
  const boundary = rest.search(/\s/)
  if (boundary >= 0) return next + boundary
  // Within one short word of the end: show the rest.
  if (next + rest.length >= text.length) return text.length
  return next
}

/** Returns the part of text to show now, and whether it has caught up.
 * Text that is already complete when first rendered (history) shows at once. */
export function useSmoothText(text: string, streaming: boolean): { text: string; caughtUp: boolean } {
  const [shown, setShown] = useState(() => (streaming ? 0 : text.length))
  const shownRef = useRef(shown)
  const textRef = useRef(text)
  const streamingRef = useRef(streaming)
  textRef.current = text
  streamingRef.current = streaming

  useEffect(() => {
    if (shownRef.current >= text.length) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(64, now - last) // a hidden window shouldn't cause a jump
      last = now
      const next = nextReveal(shownRef.current, textRef.current, dt, !streamingRef.current)
      if (next !== shownRef.current) {
        shownRef.current = next
        setShown(next)
      }
      if (next < textRef.current.length) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [text, streaming])

  const visible = Math.min(shown, text.length)
  return { text: text.slice(0, visible), caughtUp: visible >= text.length }
}

/** True once cond has held for delayMs; false as soon as it stops. Hides
 * indicators that would otherwise flash for a single frame. */
export function useDelayedFlag(cond: boolean, delayMs: number): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!cond) {
      setOn(false)
      return
    }
    const t = setTimeout(() => setOn(true), delayMs)
    return () => clearTimeout(t)
  }, [cond, delayMs])
  return cond && on
}
