import { useEffect, useRef, useState } from "react"
import { SendIcon, SquareIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useLou } from "@/lib/store"

/** Unsent text per thread, so switching threads doesn't lose a draft. */
const drafts = new Map<string, string>()

export function Composer({ threadId, running, canInterrupt }: { threadId: string; running: boolean; canInterrupt: boolean }) {
  const { send, interrupt } = useLou()
  const [text, setText] = useState(() => drafts.get(threadId) ?? "")
  const ref = useRef<HTMLTextAreaElement>(null)

  // Switching threads: load that thread's draft and focus the input.
  useEffect(() => {
    setText(drafts.get(threadId) ?? "")
    ref.current?.focus()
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

  const submit = () => {
    const t = text.trim()
    if (!t || running) return
    update("")
    void send(t)
  }

  return (
    <div className="border-t p-3">
      <div className="mx-auto flex max-w-3xl items-end gap-2">
        <Textarea
          ref={ref}
          autoFocus
          value={text}
          onChange={(e) => update(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={
            running
              ? canInterrupt
                ? "Working… press Esc to stop"
                : "Working…"
              : "Message lou… (Enter to send, Shift+Enter for a new line)"
          }
          className="max-h-48 min-h-11 resize-none"
          rows={1}
        />
        {running && canInterrupt ? (
          <Button size="icon" variant="destructive" aria-label="Stop (Esc)" title="Stop (Esc)" onClick={() => void interrupt()}>
            <SquareIcon />
          </Button>
        ) : (
          <Button size="icon" aria-label="Send" onClick={submit} disabled={!text.trim() || running}>
            <SendIcon />
          </Button>
        )}
      </div>
    </div>
  )
}
