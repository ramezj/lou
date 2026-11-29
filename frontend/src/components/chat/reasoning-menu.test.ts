import { describe, expect, it } from "vitest"

import { barsFor } from "./reasoning-menu"

const levels = (...ids: string[]) => ids.map((id) => ({ id, label: id }))

describe("barsFor", () => {
  it("spreads levels from one bar to four", () => {
    const five = levels("low", "medium", "high", "xhigh", "max")
    expect(five.map((e) => barsFor(five, e.id))).toEqual([1, 2, 3, 3, 4])
    const four = levels("minimal", "low", "medium", "high")
    expect(four.map((e) => barsFor(four, e.id))).toEqual([1, 2, 3, 4])
  })
  it("lights nothing for unknown levels and everything for a single one", () => {
    expect(barsFor(levels("low"), "low")).toBe(4)
    expect(barsFor(levels("low", "high"), "auto")).toBe(0)
  })
})
