import { describe, expect, it } from "vitest"

import { defaults, load } from "./settings"

describe("load", () => {
  it("falls back to defaults for missing, broken or wrongly typed values", () => {
    expect(load(null)).toEqual(defaults)
    expect(load("not json")).toEqual(defaults)
    expect(load("42")).toEqual(defaults)
    expect(load(JSON.stringify({ sendWith: "mod-enter", textSize: "huge", unknown: 1 }))).toEqual({ ...defaults, sendWith: "mod-enter" })
  })
  it("keeps per-agent defaults", () => {
    const agents = { codex: { model: "gpt-6.2-sol", effort: "high" } }
    expect(load(JSON.stringify({ agents })).agents).toEqual(agents)
  })
})
