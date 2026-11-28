import type { DiffLine, FileDiff } from "@/lib/diff"
import { cn } from "@/lib/utils"

/** Diffs longer than this are cut off, with a note. */
const MAX_LINES = 400

const lineStyle: Record<DiffLine["kind"], string> = {
  add: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  del: "bg-red-500/10 text-red-700 dark:text-red-300",
  ctx: "text-muted-foreground",
  gap: "bg-muted/60 text-muted-foreground italic",
}
const marker: Record<DiffLine["kind"], string> = { add: "+", del: "-", ctx: " ", gap: "" }

export function DiffStat({ diff }: { diff: Pick<FileDiff, "added" | "removed"> }) {
  return (
    <span className="font-mono text-xs tabular-nums">
      <span className="text-emerald-500">+{diff.added}</span> <span className="text-red-500">-{diff.removed}</span>
    </span>
  )
}

export function DiffView({ diff, className }: { diff: FileDiff; className?: string }) {
  const shown = diff.lines.slice(0, MAX_LINES)
  const hidden = diff.lines.length - shown.length
  return (
    <div className={cn("overflow-auto font-mono text-xs leading-5", className)}>
      {shown.map((l, i) => (
        <div key={i} className={cn("flex whitespace-pre", lineStyle[l.kind])}>
          <span className="w-6 shrink-0 select-none text-center opacity-70">{marker[l.kind]}</span>
          <span className="pr-3">{l.text || " "}</span>
        </div>
      ))}
      {hidden > 0 && <div className="px-6 py-1 text-muted-foreground italic">… {hidden} more lines</div>}
    </div>
  )
}
