import { describe, expect, it } from "vitest"

import { nextReveal } from "./smooth-text"

const text = "The quick brown fox jumps over the lazy dog and keeps running far away into the hills."

/** Simulates frames of dtMs until caught up; returns the reveal steps. */
function simulate(full: string, dtMs: number, finishing = false, from = 0) {
  const steps: number[] = []
  let shown = from
  for (let i = 0; i < 1000 && shown < full.length; i++) {
    const next = nextReveal(shown, full, dtMs, finishing)
    steps.push(next - shown)
    shown = next
  }
  return { steps, shown }
}

describe("nextReveal", () => {
  it("never goes past the text and always makes progress", () => {
    const { steps, shown } = simulate(text, 16)
    expect(shown).toBe(text.length)
    expect(steps.every((s) => s > 0)).toBe(true)
  })

  it("spreads a burst over several frames instead of showing it at once", () => {
    // A burst of the whole sentence arrives at once; the first frame shows only part.
    const first = nextReveal(0, text, 16, false)
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(text.length / 2)
    expect(simulate(text, 16).steps.length).toBeGreaterThan(5)
  })

  it("catches up faster once the stream has finished", () => {
    expect(simulate(text, 16, true).steps.length).toBeLessThan(simulate(text, 16, false).steps.length)
  })

  it("stops on word boundaries so words appear whole", () => {
    let shown = 0
    while (shown < text.length) {
      shown = nextReveal(shown, text, 16, false)
      if (shown < text.length) expect(text[shown]).toMatch(/\s/)
    }
  })

  it("reveals a small backlog slowly, not instantly", () => {
    // A few short words buffered: the first frame shows only the first.
    expect(nextReveal(0, "ab cd ef gh ij kl", 16, false)).toBe(2)
  })

  it("returns the full length when already caught up", () => {
    expect(nextReveal(5, "hello", 16, false)).toBe(5)
  })
})
