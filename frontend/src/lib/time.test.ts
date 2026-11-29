import { describe, expect, it } from "vitest"

import { dayGroup, timeAgo } from "./time"

describe("timeAgo", () => {
  const now = new Date("2026-11-29T12:00:00Z")
  const ago = (ms: number) => new Date(now.getTime() - ms)
  const min = 60_000
  const hour = 60 * min
  const day = 24 * hour

  it("rounds down into compact units", () => {
    expect(timeAgo(ago(10_000), now)).toBe("now")
    expect(timeAgo(ago(5 * min), now)).toBe("5m")
    expect(timeAgo(ago(59 * min), now)).toBe("59m")
    expect(timeAgo(ago(3 * hour), now)).toBe("3h")
    expect(timeAgo(ago(2 * day), now)).toBe("2d")
    expect(timeAgo(ago(15 * day), now)).toBe("2w")
    expect(timeAgo(ago(800 * day), now)).toBe("2y")
  })

  it("treats future times as now and bad input as empty", () => {
    expect(timeAgo(new Date(now.getTime() + hour), now)).toBe("now")
    expect(timeAgo("not a date", now)).toBe("")
  })
})

describe("dayGroup", () => {
  const now = new Date(2026, 10, 29, 9, 0)
  it("groups by local calendar day", () => {
    expect(dayGroup(new Date(2026, 10, 29, 0, 5), now)).toBe("Today")
    expect(dayGroup(new Date(2026, 10, 28, 23, 59), now)).toBe("Yesterday")
    expect(dayGroup(new Date(2026, 10, 24), now)).toBe("Previous 7 days")
    expect(dayGroup(new Date(2026, 10, 22), now)).toBe("Older")
  })
  it("treats future and invalid times sensibly", () => {
    expect(dayGroup(new Date(2026, 10, 30), now)).toBe("Today")
    expect(dayGroup("nope", now)).toBe("Older")
  })
})
