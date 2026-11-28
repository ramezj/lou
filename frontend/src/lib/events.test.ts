import { describe, expect, it } from "vitest"

import type { agent } from "../../wailsjs/go/models"
import { applyBatch, applyEvent, emptyView, replay } from "./events"

let seq = 0
const ev = (e: Partial<agent.Event> & { kind: string }): agent.Event =>
  ({ threadId: "t1", time: "", seq: ++seq, ...e }) as unknown as agent.Event

const item = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, kind: "message", role: "assistant", status: "in_progress", ...extra }) as unknown as agent.Item

const fold = (events: agent.Event[]) => events.reduce(applyEvent, emptyView())

describe("applyEvent", () => {
  it("streams text deltas into an item and completes it", () => {
    const v = fold([
      ev({ kind: "turn.started" }),
      ev({ kind: "item.started", itemId: "a", item: item("a") }),
      ev({ kind: "item.delta", itemId: "a", delta: { field: "text", text: "Hel" } as agent.Delta }),
      ev({ kind: "item.delta", itemId: "a", delta: { field: "text", text: "lo" } as agent.Delta }),
    ])
    expect(v.items.a.text).toBe("Hello")
    expect(v.running).toBe(true)

    const done = applyEvent(v, ev({ kind: "item.completed", itemId: "a", item: item("a", { text: "Hello!", status: "completed" }) }))
    expect(done.items.a.text).toBe("Hello!")
    expect(done.items.a.status).toBe("completed")
    expect(done.order).toEqual(["a"])
  })

  it("appends tool output deltas to the tool", () => {
    const tool = { kind: "command", name: "Bash", title: "ls" } as agent.ToolCall
    const v = fold([
      ev({ kind: "item.started", itemId: "t", item: item("t", { kind: "tool_call", tool }) }),
      ev({ kind: "item.delta", itemId: "t", delta: { field: "output", text: "a\n" } as agent.Delta }),
      ev({ kind: "item.delta", itemId: "t", delta: { field: "output", text: "b\n" } as agent.Delta }),
    ])
    expect(v.items.t.tool?.output).toBe("a\nb\n")
    expect(v.items.t.text).toBeUndefined()
  })

  it("ignores events it has already seen, so history and live events can merge", () => {
    const started = ev({ kind: "item.started", itemId: "a", item: item("a") })
    const delta = ev({ kind: "item.delta", itemId: "a", delta: { field: "text", text: "x" } as agent.Delta })
    const v = fold([started, delta, delta, started])
    expect(v.items.a.text).toBe("x")
    expect(v.order).toEqual(["a"])
  })

  it("tracks approvals until resolved, and clears them when the turn ends", () => {
    const approval = { id: "ap1", options: [] } as unknown as agent.ApprovalRequest
    let v = fold([ev({ kind: "turn.started" }), ev({ kind: "approval.requested", approval })])
    expect(Object.keys(v.approvals)).toEqual(["ap1"])
    v = applyEvent(v, ev({ kind: "approval.resolved", resolution: { approvalId: "ap1" } as agent.ApprovalResolution }))
    expect(v.approvals).toEqual({})

    v = applyEvent(v, ev({ kind: "approval.requested", approval }))
    v = applyEvent(v, ev({ kind: "turn.completed", turn: { status: "completed" } as agent.TurnResult }))
    expect(v.approvals).toEqual({})
    expect(v.running).toBe(false)
  })

  it("surfaces a failed turn's error", () => {
    const v = fold([
      ev({ kind: "turn.started" }),
      ev({ kind: "turn.completed", turn: { status: "failed", error: "Invalid API key" } as agent.TurnResult }),
    ])
    expect(v.error).toBe("Invalid API key")
  })

  it("adds up usage and only shows cost when a provider reports it", () => {
    let v = fold([ev({ kind: "usage", usage: { inputTokens: 10, outputTokens: 5 } as agent.Usage })])
    expect(v.usage).toMatchObject({ input: 10, output: 5, hasCost: false })
    v = applyEvent(v, ev({ kind: "usage", usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.5 } as agent.Usage }))
    expect(v.usage).toMatchObject({ input: 11, output: 6, cost: 0.5, hasCost: true })
  })

  it("ignores unknown event kinds", () => {
    const v = fold([ev({ kind: "something.new" })])
    expect(v.order).toEqual([])
  })
})

describe("replay", () => {
  it("settles items left in progress by a session that no longer exists", () => {
    const v = replay([
      ev({ kind: "turn.started" }),
      ev({ kind: "item.started", itemId: "a", item: item("a") }),
      ev({ kind: "approval.requested", approval: { id: "ap", options: [] } as unknown as agent.ApprovalRequest }),
    ])
    expect(v.items.a.status).toBe("failed")
    expect(v.running).toBe(false)
    expect(v.approvals).toEqual({})
  })
})

describe("applyBatch", () => {
  it("applies a batch to loaded threads and skips threads that aren't loaded", () => {
    const views = { t1: emptyView() }
    const batch = [
      ev({ kind: "item.started", itemId: "a", item: item("a") }),
      ev({ kind: "item.delta", itemId: "a", delta: { field: "text", text: "hi" } as agent.Delta }),
      { ...ev({ kind: "turn.started" }), threadId: "not-loaded" } as agent.Event,
    ]
    const next = applyBatch(views, batch)
    expect(next.t1.items.a.text).toBe("hi")
    expect(next["not-loaded"]).toBeUndefined()
    expect(views.t1.order).toEqual([]) // input is not mutated
  })
})

describe("turn stats", () => {
  it("records duration, tokens and cost per turn", () => {
    const v = fold([
      ev({ kind: "turn.started", turnId: "u1" }),
      ev({ kind: "usage", turnId: "u1", usage: { inputTokens: 100, outputTokens: 20, costUsd: 0.01 } as agent.Usage }),
      ev({ kind: "turn.completed", turnId: "u1", turn: { status: "interrupted", durationMs: 1500 } as agent.TurnResult }),
      ev({ kind: "turn.started", turnId: "u2" }),
    ])
    expect(v.turns.u1).toEqual({ status: "interrupted", durationMs: 1500, input: 100, output: 20, cost: 0.01 })
    expect(v.turns.u2.status).toBe("running")
    expect(replay([ev({ kind: "turn.started", turnId: "u3" })]).turns.u3.status).toBe("failed")
  })
})
