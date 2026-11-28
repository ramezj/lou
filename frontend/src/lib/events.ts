// Folds lou's canonical event stream into a view of one thread.
// This file only knows canonical events, so it works for every provider.
import { agent } from "../../wailsjs/go/models"

export type ItemView = Omit<agent.Item, "convertValues"> & { turnId?: string }

/** Stats for one turn, shown in its footer. */
export interface TurnInfo {
  status: "running" | "completed" | "interrupted" | "failed"
  durationMs?: number
  input: number
  output: number
  cost?: number
}

export interface ThreadView {
  order: string[]
  items: Record<string, ItemView>
  approvals: Record<string, agent.ApprovalRequest>
  running: boolean
  session?: agent.SessionInfo
  usage: { input: number; output: number; cost: number; hasCost: boolean }
  turns: Record<string, TurnInfo>
  error?: string
  lastSeq: number
}

export const emptyView = (): ThreadView => ({
  order: [],
  items: {},
  approvals: {},
  running: false,
  usage: { input: 0, output: 0, cost: 0, hasCost: false },
  turns: {},
  lastSeq: 0,
})

function upsert(v: ThreadView, item: ItemView): ThreadView {
  const exists = item.id in v.items
  return {
    ...v,
    order: exists ? v.order : [...v.order, item.id],
    items: { ...v.items, [item.id]: { ...v.items[item.id], ...item } },
  }
}

/** Applies one event. Events at or below lastSeq are ignored, so replayed
 * history and live events can be merged safely. */
export function applyEvent(v: ThreadView, e: agent.Event): ThreadView {
  if (e.seq <= v.lastSeq) return v
  v = { ...v, lastSeq: e.seq }

  switch (e.kind) {
    case "session.started":
      return { ...v, session: e.session, error: undefined }

    case "turn.started":
      return {
        ...v,
        running: true,
        error: undefined,
        turns: e.turnId ? { ...v.turns, [e.turnId]: { status: "running", input: 0, output: 0 } } : v.turns,
      }

    case "item.started":
    case "item.completed":
      return e.item ? upsert(v, { ...e.item, turnId: e.turnId }) : v

    case "item.delta": {
      const item = e.itemId ? v.items[e.itemId] : undefined
      if (!item || !e.delta) return v
      if (e.delta.field === "output" && item.tool) {
        return upsert(v, { ...item, tool: { ...item.tool, output: (item.tool.output ?? "") + e.delta.text } as agent.ToolCall })
      }
      return upsert(v, { ...item, text: (item.text ?? "") + e.delta.text })
    }

    case "approval.requested":
      return e.approval ? { ...v, approvals: { ...v.approvals, [e.approval.id]: e.approval } } : v

    case "approval.resolved": {
      if (!e.resolution) return v
      const { [e.resolution.approvalId]: _, ...rest } = v.approvals
      return { ...v, approvals: rest }
    }

    case "usage": {
      if (!e.usage) return v
      const u = v.usage
      const t = e.turnId ? v.turns[e.turnId] : undefined
      return {
        ...v,
        turns:
          t && e.turnId
            ? {
                ...v.turns,
                [e.turnId]: {
                  ...t,
                  input: t.input + e.usage.inputTokens,
                  output: t.output + e.usage.outputTokens,
                  cost: e.usage.costUsd != null ? (t.cost ?? 0) + e.usage.costUsd : t.cost,
                },
              }
            : v.turns,
        usage: {
          input: u.input + e.usage.inputTokens,
          output: u.output + e.usage.outputTokens,
          cost: u.cost + (e.usage.costUsd ?? 0),
          hasCost: u.hasCost || e.usage.costUsd != null,
        },
      }
    }

    case "turn.completed": {
      const t = e.turnId ? v.turns[e.turnId] : undefined
      return {
        ...v,
        turns:
          t && e.turnId
            ? { ...v.turns, [e.turnId]: { ...t, status: (e.turn?.status ?? "completed") as TurnInfo["status"], durationMs: e.turn?.durationMs } }
            : v.turns,
        running: false,
        approvals: {},
        error: e.turn?.status === "failed" ? e.turn.error || "The turn failed." : v.error,
      }
    }

    case "error":
      return { ...v, error: e.error?.message, running: e.error?.fatal ? false : v.running }

    default:
      return v // unknown kinds are ignored, never fatal
  }
}

/** Folds a batch of events into the views of the threads that are loaded.
 * Threads that aren't loaded yet are skipped; they read history on select. */
export function applyBatch(views: Record<string, ThreadView>, batch: agent.Event[]): Record<string, ThreadView> {
  const next = { ...views }
  for (const e of batch) {
    const v = next[e.threadId]
    if (v) next[e.threadId] = applyEvent(v, e)
  }
  return next
}

/** Builds a view from stored history. Anything still "in progress" in the
 * history belongs to a session that no longer exists, so it is settled. */
export function replay(events: agent.Event[]): ThreadView {
  let v = events.reduce(applyEvent, emptyView())
  const items = { ...v.items }
  for (const id of v.order) {
    if (items[id].status === "in_progress") items[id] = { ...items[id], status: "failed" }
  }
  const turns = { ...v.turns }
  for (const [id, t] of Object.entries(turns)) if (t.status === "running") turns[id] = { ...t, status: "failed" }
  v = { ...v, items, turns, running: false, approvals: {} }
  return v
}
