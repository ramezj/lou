import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowUpIcon, BotIcon, FolderIcon } from "lucide-react"

import { PickDirectory } from "../../../wailsjs/go/main/App"
import { main, store } from "../../../wailsjs/go/models"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { baseName } from "@/lib/language"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"
import { modeIcon, modelIcon, PickerMenu, StatusDot, toolbarItem } from "./picker-menu"

/** The composer, as designed in lou.pen: a frosted glass shell around a
 * darker input card. The card holds the message and a toolbar (agent,
 * permissions, model, send); the shell's footer shows where the agent
 * works. Enter sends, Shift+Enter adds a line. */
function ComposerFrame({
  text,
  onText,
  onSubmit,
  placeholder,
  inputRef,
  disabled,
  left,
  right,
  action,
  footer,
}: {
  text: string
  onText: (t: string) => void
  onSubmit: () => void
  placeholder: string
  inputRef?: React.Ref<HTMLTextAreaElement>
  disabled?: boolean
  left: ReactNode
  right: ReactNode
  action: ReactNode
  footer: ReactNode
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="composer-shell rounded-surface p-1"
    >
      <div className="composer-card flex flex-col gap-2 rounded-control px-3.5 pt-3 pb-2.5">
        <textarea
          ref={inputRef}
          autoFocus
          rows={1}
          value={text}
          disabled={disabled}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              onSubmit()
            }
          }}
          placeholder={placeholder}
          className="field-sizing-content max-h-60 min-h-7 w-full resize-none bg-transparent px-0.5 text-[15px] leading-relaxed text-foreground outline-none placeholder:text-[#a1a1a7] disabled:cursor-not-allowed"
        />
        <div className="-ml-1.5 flex min-w-0 items-center gap-0.5">
          {left}
          <div className="flex-1" />
          {right}
          {action}
        </div>
      </div>
      <div className="flex h-8 items-center gap-0.5 px-2">{footer}</div>
    </form>
  )
}

/** The glossy send button, which becomes stop while the agent works. */
function SendButton({ stop, disabled }: { stop: boolean; disabled: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="submit"
          aria-label={stop ? "Stop" : "Send"}
          disabled={disabled}
          className="solid-action flex size-7 shrink-0 items-center justify-center rounded-control transition-[transform,opacity,background-color] active:scale-95"
        >
          <span key={stop ? "stop" : "send"} className="flex animate-in zoom-in-50 fade-in duration-150">
            {stop ? <span className="size-2.5 rounded-[2px] bg-current" /> : <ArrowUpIcon className="size-4" />}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{stop ? "Stop (Esc)" : "Send (Enter)"}</TooltipContent>
    </Tooltip>
  )
}

function FolderChip({ cwd, onPick }: { cwd: string; onPick?: () => void }) {
  const content = (
    <>
      <FolderIcon className="size-3! text-[#bdbdc2]" />
      <span className="max-w-64 truncate">{cwd ? baseName(cwd) : onPick ? "Choose a folder" : "Home folder"}</span>
    </>
  )
  const cls = cn(toolbarItem, "h-6 gap-1.5 px-2 text-xs text-[#cdcdd1]")
  if (!onPick) {
    return (
      <span className={cls} title={cwd || "Your home folder"}>
        {content}
      </span>
    )
  }
  return (
    <button type="button" onClick={onPick} className={cn(cls, "hover:bg-white/6 hover:text-foreground")} title={cwd || "Pick the folder the agent works in"}>
      {content}
    </button>
  )
}

const modelOptions = (p?: main.ProviderView) =>
  (p?.models ?? []).map((m) => ({ value: m.id, label: m.name, description: m.description, icon: modelIcon(m.id) }))
const modeOptions = (p?: main.ProviderView) =>
  (p?.capabilities.permissionModes ?? []).map((m) => ({
    value: m.id,
    label: m.label,
    description: m.description,
    icon: modeIcon(m.id),
    danger: !!m.danger,
  }))

const pick = (options: { value: string }[], v: string) => (options.some((o) => o.value === v) ? v : (options[0]?.value ?? ""))

// The home composer remembers the last agent, model and mode you used.
const PREFS = "lou.home"
function loadPrefs(): { providerId?: string; model?: string; mode?: string } {
  try {
    return JSON.parse(localStorage.getItem(PREFS) ?? "{}")
  } catch {
    return {}
  }
}
function savePrefs(p: { providerId: string; model: string; mode: string }) {
  try {
    localStorage.setItem(PREFS, JSON.stringify(p))
  } catch {
    // Storage can be unavailable; the defaults are fine.
  }
}

/** The home screen composer: pick an agent, model, permissions and folder,
 * and the first message starts a new thread. */
export function HomeComposer() {
  const { providers, homeCwd, setHomeCwd, start } = useLou()
  const [prefs, setPrefs] = useState(loadPrefs)
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)

  const usable = providers.filter((p) => p.status.available)
  const provider =
    usable.find((p) => p.info.id === prefs.providerId) ?? usable.find((p) => p.info.kind !== "dev") ?? usable[0]
  const models = modelOptions(provider)
  const modes = modeOptions(provider)
  const model = pick(models, prefs.model ?? "")
  const mode = pick(modes, prefs.mode ?? "")

  const update = (next: Partial<typeof prefs>) => {
    const p = { ...prefs, ...next }
    setPrefs(p)
    savePrefs({ providerId: p.providerId ?? "", model: p.model ?? "", mode: p.mode ?? "" })
  }

  const submit = async () => {
    const t = text.trim()
    if (!t || !provider || sending) return
    setSending(true)
    const ok = await start({ providerId: provider.info.id, model, permissionMode: mode, effort: "", cwd: homeCwd, title: "" }, t)
    setSending(false)
    if (ok) setText("")
  }

  return (
    <ComposerFrame
      text={text}
      onText={setText}
      onSubmit={submit}
      disabled={!provider}
      placeholder={provider ? "Describe a task or ask a question" : "No agents available yet. Install Claude Code to get started."}
      left={
        <>
          <PickerMenu
            title="Agent"
            side="bottom"
            icon={<BotIcon className="text-orange-soft" />}
            value={provider?.info.id ?? ""}
            onChange={(v) => update({ providerId: v, model: "", mode: "" })}
            triggerClassName="text-foreground"
            options={providers.map((p) => ({
              value: p.info.id,
              label: p.info.name,
              description: p.status.available ? p.info.description : p.status.message || "Not set up",
              icon: <StatusDot ok={p.status.available} />,
              disabled: !p.status.available,
            }))}
          />
          <PickerMenu title="Permissions" side="bottom" icon={modeIcon(mode)} value={mode} options={modes} onChange={(v) => update({ mode: v })} />
        </>
      }
      right={<PickerMenu title="Model" side="bottom" align="end" icon={modelIcon(model)} value={model} options={models} onChange={(v) => update({ model: v })} />}
      action={<SendButton stop={false} disabled={!provider || sending || !text.trim()} />}
      footer={
        <FolderChip
          cwd={homeCwd}
          onPick={async () => {
            const dir = await PickDirectory()
            if (dir) setHomeCwd(dir)
          }}
        />
      }
    />
  )
}

/** Unsent text per thread, so switching threads doesn't lose a draft. */
const drafts = new Map<string, string>()

/** The composer inside a thread. Esc stops a running turn. */
export function ThreadComposer({ thread, provider, running }: { thread: store.Thread; provider?: main.ProviderView; running: boolean }) {
  const { send, interrupt, updateSettings } = useLou()
  const [text, setText] = useState(() => drafts.get(thread.id) ?? "")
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

  const onText = (t: string) => {
    setText(t)
    if (t) drafts.set(thread.id, t)
    else drafts.delete(thread.id)
  }

  const stop = running && canInterrupt
  const submit = () => {
    if (running) {
      if (canInterrupt) void interrupt()
      return
    }
    const t = text.trim()
    if (!t) return
    onText("")
    void send(t)
  }

  const models = modelOptions(provider)
  const modes = modeOptions(provider)
  const model = pick(models, thread.model)
  const mode = pick(modes, thread.permissionMode)

  return (
    <ComposerFrame
      text={text}
      onText={onText}
      onSubmit={submit}
      inputRef={input}
      placeholder={stop ? "Working… press Esc to stop" : "Ask a follow-up"}
      left={
        <>
          <PickerMenu
            title="Agent"
            locked
            icon={<BotIcon className="text-orange-soft" />}
            value={thread.providerId}
            triggerClassName="text-foreground"
            options={[{ value: thread.providerId, label: provider?.info.name ?? thread.providerId }]}
          />
          <PickerMenu title="Permissions" icon={modeIcon(mode)} value={mode} options={modes} disabled={running} onChange={(v) => void updateSettings({ model, permissionMode: v })} />
        </>
      }
      right={<PickerMenu title="Model" align="end" icon={modelIcon(model)} value={model} options={models} disabled={running} onChange={(v) => void updateSettings({ model: v, permissionMode: mode })} />}
      action={<SendButton stop={stop} disabled={!stop && (running || !text.trim())} />}
      footer={
        <>
          <FolderChip cwd={thread.cwd} />
          <div className="flex-1" />
          {stop && <span className="px-2 text-[11.5px] text-faint">Esc to stop</span>}
        </>
      }
    />
  )
}
