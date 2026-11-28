import { useEffect, useRef, useState, type FormEvent } from "react"
import { ArrowUpIcon, SquareIcon } from "lucide-react"

import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupText, InputGroupTextarea } from "@/components/ui/input-group"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"

/** Unsent text per thread, so switching threads doesn't lose a draft. */
const drafts = new Map<string, string>()

/** The AI Elements Prompt Input pattern: a growing textarea in an Input
 * Group, with a send button that turns into a stop button while the agent
 * works. Enter sends, Shift+Enter adds a line, Esc stops. */
export function PromptInput({ threadId, running, canInterrupt, hint }: { threadId: string; running: boolean; canInterrupt: boolean; hint?: string }) {
  const { send, interrupt } = useLou()
  const [text, setText] = useState(() => drafts.get(threadId) ?? "")
  const form = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  // Switching threads: load that thread's draft and focus the input.
  useEffect(() => {
    setText(drafts.get(threadId) ?? "")
    input.current?.focus()
  }, [threadId])

  // Esc stops a running turn from anywhere in the window.
  useEffect(() => {
    if (!running || !canInterrupt) return
    const onKey = (e: KeyboardEvent) => {
      // Let open dialogs and menus handle their own Esc.
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("[role=dialog],[role=menu],[role=listbox]")) {
        void interrupt()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [running, canInterrupt, interrupt])

  const update = (t: string) => {
    setText(t)
    if (t) drafts.set(threadId, t)
    else drafts.delete(threadId)
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (running) {
      if (canInterrupt) void interrupt()
      return
    }
    const t = text.trim()
    if (!t) return
    update("")
    void send(t)
  }

  const stop = running && canInterrupt
  return (
    <div className="px-4 pb-4">
      <form ref={form} onSubmit={onSubmit} className="mx-auto max-w-3xl">
        <InputGroup className="rounded-2xl bg-background shadow-sm transition-shadow focus-within:shadow-md dark:bg-input/20">
          <InputGroupTextarea
            ref={input}
            autoFocus
            rows={1}
            value={text}
            onChange={(e) => update(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                form.current?.requestSubmit()
              }
            }}
            placeholder={running ? "lou is working…" : "Ask lou to do something…"}
            className="max-h-52 min-h-14 px-4 pt-3.5 text-sm"
          />
          <InputGroupAddon align="block-end" className="px-3 pb-3">
            <InputGroupText className="text-xs text-muted-foreground/80">
              {stop ? "Esc to stop" : (hint ?? "Enter to send · Shift+Enter for a new line")}
            </InputGroupText>
            <InputGroupButton
              type="submit"
              variant={stop ? "secondary" : "default"}
              size="icon-sm"
              aria-label={stop ? "Stop" : "Send"}
              disabled={!stop && (running || !text.trim())}
              className={cn("ml-auto rounded-full transition-[background-color,transform] active:scale-90")}
            >
              {/* key: the icon swaps with a little pop instead of a hard cut */}
              <span key={stop ? "stop" : "send"} className="animate-in zoom-in-50 fade-in duration-150">
                {stop ? <SquareIcon className="size-3.5 fill-current" /> : <ArrowUpIcon className="size-4" />}
              </span>
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  )
}
