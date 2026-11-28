import { describe, expect, it } from "vitest"

import { buildBlocks } from "./blocks"
import type { ItemView } from "./events"

const user = (id: string): ItemView => ({ id, kind: "message", role: "user", status: "completed", text: id })
const agentItem = (id: string, turnId: string, kind = "message"): ItemView =>
  ({ id, kind, role: kind === "message" ? "assistant" : undefined, status: "completed", turnId }) as ItemView

describe("buildBlocks", () => {
  it("groups a turn's items into one reply after the user's message", () => {
    const items = [user("u1"), agentItem("r1", "t1", "reasoning"), agentItem("tool1", "t1", "tool_call"), agentItem("m1", "t1"), user("u2"), agentItem("m2", "t2")]
    const blocks = buildBlocks(
      items.map((i) => i.id),
      Object.fromEntries(items.map((i) => [i.id, i])),
    )
    expect(blocks.map((b) => (b.kind === "user" ? `user:${b.id}` : `reply:${b.ids.join("+")}`))).toEqual([
      "user:u1",
      "reply:r1+tool1+m1",
      "user:u2",
      "reply:m2",
    ])
  })

  it("starts a new reply when the turn changes without a user message", () => {
    const items = [agentItem("a", "t1"), agentItem("b", "t2")]
    const blocks = buildBlocks(["a", "b"], Object.fromEntries(items.map((i) => [i.id, i])))
    expect(blocks).toHaveLength(2)
  })

  it("skips ids with no item", () => {
    expect(buildBlocks(["missing"], {})).toEqual([])
  })
})
