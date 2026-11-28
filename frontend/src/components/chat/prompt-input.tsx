import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { ArrowUpIcon, BotIcon, CpuIcon, ShieldCheckIcon, SquareIcon } from "lucide-react"

import { main, store } from "../../../wailsjs/go/models"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"

/** Unsent text per thread, so switching threads doesn't lose a draft. */
const drafts = new Map<string, string>()

/** The AI Elements Prompt Input pattern with a toolbar, Cursor/T3 style:
 * the message on top; the agent, model and permission mode below, with the
 * send button (which becomes stop while the agent works) on the right.
 * Enter sends, Shift+Enter adds a line, Esc stops. */
export function PromptInput({ thread, provider, running }: { thread: store.Thread; provider?: main.ProviderView; running: boolean }) {
  const { send, interrupt, updateSettings } = useLou()
  const [text, setText] = useState(() => drafts.get(thread.id) ?? "")
  const form = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const canInterrupt = provider?.capabilities.interrupt ?? false

  // Switching threads: load that thread's draft and focus the input.
  useEffect(() => {
    setText(drafts.get(thread.id) ?? "")
    input.current?.focus()
  }, [thread.id])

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
    if (t) drafts.set(thread.id, t)
    else drafts.delete(thread.id)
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

  const models = provider?.models ?? []
  const modes = provider?.capabilities.permissionModes ?? []
  const model = models.some((m) => m.id === thread.model) ? thread.model : (models[0]?.id ?? "")
  const mode = modes.some((m) => m.id === thread.permissionMode) ? thread.permissionMode : (modes[0]?.id ?? "")
  const stop = running && canInterrupt
  const canSend = !running && text.trim().length > 0

  return (
    <div className="px-4 pb-4">
      <form ref={form} onSubmit={onSubmit} className="mx-auto max-w-3xl">
        <InputGroup className="glass rounded-2xl transition-[border-color,box-shadow] dark:bg-transparent">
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
            placeholder={stop ? "Working… press Esc to stop" : "Ask lou to do anything"}
            className="max-h-60 min-h-11 px-3.5 pt-3 pb-1 text-sm leading-relaxed"
          />
          <InputGroupAddon align="block-end" className="min-w-0 gap-0.5 px-2 pt-1 pb-2 *:min-w-0">
            <ToolbarLabel icon={<BotIcon />}>{provider?.info.name ?? thread.providerId}</ToolbarLabel>
            {models.length > 1 && (
              <ToolbarSelect
                icon={<CpuIcon />}
                label="Model"
                value={model}
                disabled={running}
                onChange={(v) => void updateSettings(v, mode)}
                options={models.map((m) => ({ value: m.id, label: m.name }))}
              />
            )}
            {modes.length > 1 && (
              <ToolbarSelect
                icon={<ShieldCheckIcon />}
                label="Permissions"
                value={mode}
                disabled={running}
                onChange={(v) => void updateSettings(model, v)}
                options={modes.map((m) => ({ value: m.id, label: m.label }))}
              />
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <InputGroupButton
                  type="submit"
                  variant={stop ? "secondary" : "ghost"}
                  size="icon-sm"
                  aria-label={stop ? "Stop" : "Send"}
                  disabled={!stop && !canSend}
                  className={cn(
                    "ml-auto size-7 rounded-full transition-[background-color,opacity,transform] active:scale-90 disabled:opacity-30",
                    !stop && "gloss hover:brightness-105",
                  )}
                >
                  {/* key: the icon swaps with a small pop instead of a hard cut */}
                  <span key={stop ? "stop" : "send"} className="flex animate-in zoom-in-50 fade-in duration-150">
                    {stop ? <SquareIcon className="size-3 fill-current" /> : <ArrowUpIcon className="size-4" />}
                  </span>
                </InputGroupButton>
              </TooltipTrigger>
              <TooltipContent side="top">{stop ? "Stop (Esc)" : "Send (Enter)"}</TooltipContent>
            </Tooltip>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  )
}

const toolbarItem =
  "flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0"

function ToolbarLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className={toolbarItem}>
      {icon}
      <span className="max-w-40 truncate">{children}</span>
    </span>
  )
}

/** A compact, borderless select for the composer toolbar. */
function ToolbarSelect({
  icon,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  icon: ReactNode
  label: string
  value: string
  options: { value: string; label: string }[]
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        size="sm"
        aria-label={label}
        className={cn(
          toolbarItem,
          "w-auto border-0 bg-transparent py-0 shadow-none hover:bg-muted hover:text-foreground focus-visible:ring-2 dark:bg-transparent dark:hover:bg-muted [&>svg:last-child]:size-3 [&>svg:last-child]:opacity-60",
        )}
      >
        {icon}
        <span className="max-w-36 truncate">
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent position="popper" side="top" align="start" className="min-w-48">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className="text-xs">
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
