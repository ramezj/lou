import { isValidElement, memo, type ReactNode } from "react"
import { Streamdown, type AnimateOptions, type Components } from "streamdown"

import { BrowserOpenURL } from "../../../wailsjs/runtime/runtime"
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

/** Words fade and un-blur in as they stream. */
const animation: AnimateOptions = { animation: "blurIn", sep: "word", duration: 280, stagger: 8 }

/** Assistant Markdown, rendered with Streamdown. While streaming it heals
 * unfinished Markdown (an open **, a half-written fence) and reveals new
 * words smoothly. Streamdown memoizes per block, so only the block being
 * written re-renders. */
export const MarkdownText = memo(function MarkdownText({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <Streamdown
      mode="streaming"
      isAnimating={streaming}
      animated={animation}
      caret={streaming ? "circle" : undefined}
      controls={false}
      lineNumbers={false}
      components={components}
      className="text-sm leading-relaxed"
    >
      {text}
    </Streamdown>
  )
})
