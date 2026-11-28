import { isValidElement, memo, useRef, useState, type ComponentProps, type ReactNode } from "react"
import Markdown, { type Components } from "react-markdown"
import rehypeHighlight from "rehype-highlight"
import remarkGfm from "remark-gfm"
import { CheckIcon, CopyIcon } from "lucide-react"

import { BrowserOpenURL, ClipboardSetText } from "../../wailsjs/runtime/runtime"
import "highlight.js/styles/github-dark.css"

const remarkPlugins = [remarkGfm]
// detect: guess the language of unlabeled code blocks.
const rehypePlugins: ComponentProps<typeof Markdown>["rehypePlugins"] = [[rehypeHighlight, { detect: true }]]

/** The language of a <pre><code class="language-x"> block, if labeled. */
function languageOf(children: ReactNode): string {
  if (!isValidElement<{ className?: string }>(children)) return ""
  const m = /language-([\w-]+)/.exec(children.props.className ?? "")
  return m?.[1] ?? ""
}

function CodeBlock({ children, ...props }: ComponentProps<"pre">) {
  const ref = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState(false)
  const lang = languageOf(children)

  const copy = async () => {
    const text = ref.current?.textContent ?? ""
    if (await ClipboardSetText(text)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border bg-muted/40">
      <div className="flex items-center justify-between border-b px-3 py-1 text-xs text-muted-foreground">
        <span className="font-mono">{lang || "code"}</span>
        <button onClick={copy} className="flex items-center gap-1 hover:text-foreground" aria-label="Copy code">
          {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre ref={ref} {...props}>
        {children}
      </pre>
    </div>
  )
}

const components: Components = {
  pre: CodeBlock,
  // The app lives in a webview: a normal link would navigate lou itself
  // away, so links open in the user's browser instead.
  a: ({ href, children, ...props }) => (
    <a
      {...props}
      href={href}
      onClick={(e) => {
        e.preventDefault()
        if (href && /^(https?|mailto):/i.test(href)) BrowserOpenURL(href)
      }}
    >
      {children}
    </a>
  ),
}

/** Renders assistant Markdown. Memoized on the text, so finished messages
 * never re-render while another message streams. */
export const MarkdownText = memo(function MarkdownText({ text }: { text: string }) {
  return (
    <div className="prose-lou text-sm leading-relaxed">
      <Markdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
        {text}
      </Markdown>
    </div>
  )
})
