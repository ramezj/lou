import { memo, type ReactNode } from "react"

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import { useHighlightedCode } from "@/hooks/use-highlighted-code"
import type { DiffLine, FileDiff } from "@/lib/diff"
import { baseName } from "@/lib/language"
import { cn } from "@/lib/utils"

/** Diffs and outputs longer than this are cut off, with a note. */
const MAX_LINES = 500

/** Highlighted code with a header and copy button. Highlighting is
 * incremental, so a block that is still streaming stays cheap. */
export const HighlightedCode = memo(function HighlightedCode({
  code,
  language,
  title,
  size = "default",
  wrap = false,
  className,
  contentClassName,
}: {
  code: string
  language: string
  title?: ReactNode
  size?: "default" | "sm"
  wrap?: boolean
  className?: string
  contentClassName?: string
}) {
  const lines = useHighlightedCode(code, language)
  const shown = lines.slice(0, MAX_LINES)
  return (
    <CodeBlock size={size} className={className}>
      <CodeBlockHeader>
        <CodeBlockTitle className="font-mono text-xs text-muted-foreground">{title ?? (language || "text")}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent wrap={wrap} className={contentClassName}>
        {shown.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
        {lines.length > shown.length && (
          <CodeBlockLine className="text-muted-foreground italic">… {lines.length - shown.length} more lines</CodeBlockLine>
        )}
      </CodeBlockContent>
    </CodeBlock>
  )
})

export function DiffStat({ diff, className }: { diff: Pick<FileDiff, "added" | "removed">; className?: string }) {
  return (
    <span className={cn("shrink-0 font-mono text-xs tabular-nums", className)}>
      <span className="text-emerald-600 dark:text-emerald-400">+{diff.added}</span>{" "}
      <span className="text-red-600 dark:text-red-400">−{diff.removed}</span>
    </span>
  )
}

const lineClass: Record<DiffLine["kind"], string> = {
  add: "bg-emerald-500/10 after:text-emerald-600 dark:after:text-emerald-400",
  del: "",
  ctx: "text-muted-foreground",
  gap: "text-muted-foreground/80 italic",
}
const lineVariant = { add: "added", del: "removed", ctx: "default", gap: "highlighted" } as const

/** A file diff as a code block with added and removed lines. */
export const DiffBlock = memo(function DiffBlock({ diff, className }: { diff: FileDiff; className?: string }) {
  const shown = diff.lines.slice(0, MAX_LINES)
  const text = diff.lines.filter((l) => l.kind !== "gap" && l.kind !== "del").map((l) => l.text).join("\n")
  return (
    <CodeBlock size="sm" className={className}>
      <CodeBlockHeader>
        <CodeBlockTitle className="font-mono text-xs">{baseName(diff.path)}</CodeBlockTitle>
        <DiffStat diff={diff} />
        <CodeBlockActions>
          <CodeBlockCopyButton value={text} aria-label="Copy new text" />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent className="max-h-80">
        {shown.map((l, i) => (
          <CodeBlockLine key={i} variant={lineVariant[l.kind]} className={lineClass[l.kind]}>
            {l.text}
          </CodeBlockLine>
        ))}
        {diff.lines.length > shown.length && (
          <CodeBlockLine className="text-muted-foreground italic">… {diff.lines.length - shown.length} more lines</CodeBlockLine>
        )}
      </CodeBlockContent>
    </CodeBlock>
  )
})
