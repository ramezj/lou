import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { MarkdownText } from "./markdown"

const render = (text: string, streaming = false) => renderToString(<MarkdownText text={text} streaming={streaming} />)

describe("MarkdownText", () => {
  it("routes fenced code to the AI Elements Code Block", () => {
    const html = render("Here:\n\n```ts\nconst x = 1\n```\n")
    expect(html).toContain('data-slot="code-block"')
    expect(html).toContain("const x = 1")
    expect(html).toMatch(/data-slot="code-block-title"[^>]*>ts</) // the language label
  })

  it("keeps inline code inline", () => {
    const html = render("Run `npm test` now.")
    expect(html).not.toContain('data-slot="code-block"')
    expect(html).toContain("npm test")
  })

  it("heals unfinished Markdown while streaming", () => {
    // An unclosed ** mid-stream should render as bold, not as literal stars.
    const html = render("This is **very", true)
    expect(html).not.toContain("**")
    expect(html).toContain("very")
  })
})
