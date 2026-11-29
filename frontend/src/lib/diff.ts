// Builds line diffs for file-change tool calls, whatever the provider.
import { diffLines } from "diff"

import type { agent } from "../../wailsjs/go/models"

export type DiffLineKind = "add" | "del" | "ctx" | "gap"

export interface DiffLine {
  kind: DiffLineKind
  text: string
}

export interface FileDiff {
  path: string
  lines: DiffLine[]
  added: number
  removed: number
  /** The file is being created (Write), so every line is new. */
  created: boolean
}

/** Splits text into lines, dropping the empty piece after a final newline. */
function splitLines(s: string): string[] {
  const lines = s.split("\n")
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop()
  return lines
}

function count(lines: DiffLine[], kind: DiffLineKind) {
  return lines.filter((l) => l.kind === kind).length
}

/** A line diff of two strings. Unchanged runs longer than 2*context are
 * collapsed to a "gap" line. */
export function diffStrings(before: string, after: string, context = 3): DiffLine[] {
  const out: DiffLine[] = []
  const parts = diffLines(before, after)
  parts.forEach((part, i) => {
    const lines = splitLines(part.value)
    if (part.added) {
      for (const text of lines) out.push({ kind: "add", text })
    } else if (part.removed) {
      for (const text of lines) out.push({ kind: "del", text })
    } else {
      const first = i === 0
      const last = i === parts.length - 1
      const keepHead = first ? 0 : context
      const keepTail = last ? 0 : context
      if (lines.length > keepHead + keepTail + 1) {
        for (const text of lines.slice(0, keepHead)) out.push({ kind: "ctx", text })
        const hidden = lines.length - keepHead - keepTail
        out.push({ kind: "gap", text: `${hidden} unchanged line${hidden === 1 ? "" : "s"}` })
        for (const text of lines.slice(lines.length - keepTail)) out.push({ kind: "ctx", text })
      } else {
        for (const text of lines) out.push({ kind: "ctx", text })
      }
    }
  })
  return out
}

/** Parses a unified diff ("@@ … @@", "+", "-", " " lines). */
export function parseUnified(patch: string): DiffLine[] {
  const out: DiffLine[] = []
  for (const line of splitLines(patch)) {
    if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ") || line.startsWith("index ")) continue
    if (line.startsWith("\\")) continue // "\ No newline at end of file"
    if (line.startsWith("@@")) out.push({ kind: "gap", text: line })
    else if (line.startsWith("+")) out.push({ kind: "add", text: line.slice(1) })
    else if (line.startsWith("-")) out.push({ kind: "del", text: line.slice(1) })
    else out.push({ kind: "ctx", text: line.startsWith(" ") ? line.slice(1) : line })
  }
  return out
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined)

/** Diffs for a file-change tool call, or [] if its input isn't understood.
 * Uses the canonical changes list when a provider sends one (Codex), and
 * otherwise knows Claude Code's Edit, MultiEdit and Write inputs, and
 * unified patches. */
export function fileChangeDiffs(tool: Pick<agent.ToolCall, "kind" | "input" | "paths" | "changes">): FileDiff[] {
  if (tool.kind !== "file_change") return []
  if (tool.changes?.length) return tool.changes.map(changeDiff)
  const input = (tool.input ?? {}) as Record<string, unknown>
  const path = str(input.file_path) ?? str(input.path) ?? tool.paths?.[0] ?? "file"

  const make = (lines: DiffLine[], created = false): FileDiff => ({
    path,
    lines,
    added: count(lines, "add"),
    removed: count(lines, "del"),
    created,
  })

  // Edit: one replacement.
  const oldS = str(input.old_string)
  const newS = str(input.new_string)
  if (oldS !== undefined && newS !== undefined) return [make(diffStrings(oldS, newS))]

  // MultiEdit: several replacements in one file.
  if (Array.isArray(input.edits)) {
    const lines: DiffLine[] = []
    input.edits.forEach((e, i) => {
      const ed = (e ?? {}) as Record<string, unknown>
      if (i > 0) lines.push({ kind: "gap", text: "…" })
      lines.push(...diffStrings(str(ed.old_string) ?? "", str(ed.new_string) ?? ""))
    })
    return [make(lines)]
  }

  // Write: a whole new file.
  const content = str(input.content)
  if (content !== undefined) return [make(splitLines(content).map((text) => ({ kind: "add", text })), true)]

  // A unified diff, as patch-based agents send.
  const patch = str(input.diff) ?? str(input.patch) ?? str(input.unified_diff)
  if (patch !== undefined) return [make(parseUnified(patch))]

  return []
}

/** One canonical file change: a unified diff (or old and new texts) for
 * updates, the whole content for adds, and nothing to show for deletes. */
function changeDiff(c: agent.FileChange): FileDiff {
  const created = c.kind === "add"
  const lines: DiffLine[] =
    c.kind === "add"
      ? splitLines(c.diff || c.newText || "").map((text) => ({ kind: "add", text }))
      : c.kind === "delete"
        ? []
        : c.diff
          ? parseUnified(c.diff)
          : diffStrings(c.oldText ?? "", c.newText ?? "")
  const path = c.movePath ? `${c.path} → ${c.movePath}` : c.path
  return { path, lines, added: count(lines, "add"), removed: count(lines, "del"), created }
}
