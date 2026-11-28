// Groups a thread's items into what the chat renders: each user message on
// its own, and everything the agent does in one turn as one reply.

import type { ItemView } from "./events"

export type Block =
  | { kind: "user"; id: string; item: ItemView }
  | { kind: "assistant"; id: string; turnId?: string; ids: string[] }

export function buildBlocks(order: string[], items: Record<string, ItemView>): Block[] {
  const blocks: Block[] = []
  for (const id of order) {
    const item = items[id]
    if (!item) continue
    if (item.kind === "message" && item.role === "user") {
      blocks.push({ kind: "user", id, item })
      continue
    }
    const last = blocks[blocks.length - 1]
    if (last?.kind === "assistant" && last.turnId === item.turnId) last.ids.push(id)
    else blocks.push({ kind: "assistant", id: `reply-${id}`, turnId: item.turnId, ids: [id] })
  }
  return blocks
}
