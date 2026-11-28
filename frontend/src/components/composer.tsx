import { useRef, useState } from "react"
import { SendIcon, SquareIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useLou } from "@/lib/store"

export function Composer({ running, canInterrupt }: { running: boolean; canInterrupt: boolean }) {
  const { send, interrupt } = useLou()
  const [text, setText] = useState("")
  const ref = useRef<HTMLTextAreaElement>(null)

  const submit = () => {
    const t = text.trim()
    if (!t || running) return
    setText("")
    void send(t)
  }

  return (
    <div className="border-t p-3">
      <div className="mx-auto flex max-w-3xl items-end gap-2">
        <Textarea
          ref={ref}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={running ? "Working… (Stop to interrupt)" : "Message lou… (Enter to send, Shift+Enter for a new line)"}
          className="max-h-48 min-h-11 resize-none"
          rows={1}
        />
        {running && canInterrupt ? (
          <Button size="icon" variant="destructive" aria-label="Stop" onClick={() => void interrupt()}>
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
