import { isValidElement, memo, useEffect, useState, type ReactNode } from "react"
import { Streamdown, type AnimateOptions, type Components } from "streamdown"

import { BrowserOpenURL } from "../../../wailsjs/runtime/runtime"
import { useDelayedFlag, useSmoothText } from "@/lib/smooth-text"
import { HighlightedCode } from "./code"

/** The plain text inside rendered children. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

const components: Components = {
  // Fenced code arrives as <pre><code class="language-x">…</code></pre>; it
  // goes to the AI Elements Code Block. Only inline code reaches `code`.
  pre: ({ children }) => {
    const child = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null
    const language = /language-([\w-]+)/.exec(child?.props.className ?? "")?.[1] ?? ""
    return (
      <HighlightedCode
        code={textOf(child?.props.children ?? children)}
        language={language}
        size="sm"
        className="my-1"
        contentClassName="max-h-96"
      />
    )
  },
  code: ({ children }) => <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>,
  // lou runs in a webview: a normal link would navigate the app itself
  // away, so links open in the user's browser instead.
  a: ({ href, children, node: _node, ...props }) => (
    <a
      {...props}
      href={href}
      className="font-medium text-primary underline underline-offset-4"
      onClick={(e) => {
        e.preventDefault()
        if (href && /^(https?|mailto):/i.test(href)) BrowserOpenURL(href)
      }}
    >
      {children}
    </a>
  ),
}

/** New words fade in. Opacity only: cheap, and the pacing does the rest. */
const animation: AnimateOptions = { animation: "fadeIn", sep: "word", duration: 180, stagger: 0 }

/** Assistant Markdown, rendered with Streamdown.
 *
 * While streaming, the text is paced (useSmoothText) so bursts from the
 * model appear at an even rate, and Streamdown heals unfinished Markdown
 * (an open **, a half-written fence). It keeps animating until the paced
 * text has caught up, so the end of a reply doesn't snap in. Streamdown
 * memoizes per block, so only the block being written re-renders. */
export const MarkdownText = memo(function MarkdownText({
  id = "",
  text,
  streaming,
  onSettled,
}: {
  id?: string
  text: string
  streaming: boolean
  /** Called with id once a live reply has finished revealing. */
  onSettled?: (id: string) => void
}) {
  const smooth = useSmoothText(text, streaming)
  // History renders static. A live reply keeps animating a moment after
  // the text catches up, so the last words finish fading instead of popping.
  const [live] = useState(streaming)
  const settled = useDelayedFlag(!streaming && smooth.caughtUp, 300)
  const animating = live && !settled
  // A reply that arrived already complete has nothing to reveal: settled now.
  useEffect(() => {
    if (!live || settled) onSettled?.(id)
  }, [live, settled, onSettled, id])
  return (
    <Streamdown
      mode="streaming"
      isAnimating={animating}
      animated={animation}
      caret={animating ? "circle" : undefined}
      controls={false}
      lineNumbers={false}
      components={components}
      className="text-sm leading-relaxed"
    >
      {smooth.text}
    </Streamdown>
  )
})
