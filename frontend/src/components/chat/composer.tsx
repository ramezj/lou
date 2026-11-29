import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowUpIcon, CheckIcon, ChevronDownIcon, FolderGit2Icon, FolderIcon, GitBranchIcon, MonitorIcon } from "lucide-react"

import { PickDirectory, Worktrees } from "../../../wailsjs/go/main/App"
import { main, store, worktree } from "../../../wailsjs/go/models"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useGitInfo } from "@/lib/git"
import { baseName } from "@/lib/language"
import { useSettings, type AgentDefaults } from "@/lib/settings"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"
import { ModelPicker } from "./model-picker"
import { modeIcon, PickerMenu } from "./picker-menu"
import { ReasoningMenu } from "./reasoning-menu"

/* The composer, as designed in lou.pen. A glass shell (8px corners, 4px
 * padding) holds a solid card whose corners are 8 - 4 = 4px. Two columns
 * line up through the whole thing, counting the 1px borders:
 *   left:  the typed text, the first toolbar item's content and the footer's
 *          first icon all start 20px from the shell's outer edge
 *          (1 border + 4 padding + 1 border + 14);
 *   right: the send button and the footer hint both end 14px from it
 *          (1 + 4 + 1 + 8 on the card; 1 + 4 + 9 on the footer). */
function ComposerFrame({
  text,
  onText,
  onSubmit,
  placeholder,
  inputRef,
  disabled,
  tall,
  tools,
  action,
  footer,
}: {
  text: string
  onText: (t: string) => void
  onSubmit: () => void
  placeholder: string
  inputRef?: React.Ref<HTMLTextAreaElement>
  /** Room for three lines before typing (the home screen). */
  tall?: boolean
  disabled?: boolean
  tools: ReactNode
  action: ReactNode
  footer: ReactNode
}) {
  const sendWith = useSettings((s) => s.sendWith)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="composer-shell rounded-surface p-1 pb-0"
    >
      <div className="composer-card flex flex-col rounded-control">
        <div className="px-3.5 pt-4 pb-5">
          <textarea
            ref={inputRef}
            autoFocus
            rows={1}
            value={text}
            disabled={disabled}
            onChange={(e) => onText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return
              // Enter sends, or Ctrl/Cmd+Enter does when set so; the other adds a line.
              const mod = e.ctrlKey || e.metaKey
              if (mod === (sendWith === "mod-enter")) {
                e.preventDefault()
                onSubmit()
              } else if (mod) {
                e.preventDefault()
                document.execCommand("insertText", false, "\n")
              }
            }}
            placeholder={placeholder}
            className={cn("field-sizing-content block max-h-60 w-full resize-none bg-transparent p-0 text-[15px] leading-normal text-foreground outline-none placeholder:text-faint disabled:cursor-not-allowed", tall ? "min-h-[67px]" : "min-h-[22px]")}
          />
        </div>
        <div className="flex min-w-0 items-center gap-0.5 pr-2 pb-2 pl-1.5">
          {tools}
          <div className="flex-1" />
          {action}
        </div>
      </div>
      {/* The footer runs to the shell's bottom border (no padding under it),
          so its text sits in the middle of the gap between the card and the
          shell's edge: 9px above and 9px below. */}
      <div className="flex h-[34px] items-center gap-3.5 pr-[9px] pl-[15px] text-xs">{footer}</div>
    </form>
  )
}

/** The send button, which becomes stop while the agent works. */
function SendButton({ stop, disabled }: { stop: boolean; disabled: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="submit"
          aria-label={stop ? "Stop" : "Send"}
          disabled={disabled}
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-control transition-[transform,opacity,background-color] active:scale-95",
            stop ? "bg-white/10 text-foreground hover:bg-white/15" : "solid-action",
          )}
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

/** Where the agent works: local checkout or worktree, then folder and
 * branch. On the home screen the folder can be changed, and "Local" opens a
 * menu to start in a new worktree or an existing one. */
function WorkspaceBar({
  cwd,
  onPick,
  hint,
  newWorktree,
  onRunIn,
}: {
  cwd: string
  onPick?: () => void
  hint: ReactNode
  /** The thread will start in a new worktree of cwd. */
  newWorktree?: boolean
  /** Choose local (optionally switching to an existing worktree's folder)
   * or a new worktree. */
  onRunIn?: (worktree: boolean, path?: string) => void
}) {
  const git = useGitInfo(cwd)
  const prefix = useSettings((s) => s.branchPrefix)
  const folder = (
    <>
      <FolderIcon className="size-3.5 shrink-0 text-faint" />
      <span className="max-w-56 truncate">{cwd ? baseName(cwd) : onPick ? "Choose a folder" : "Home folder"}</span>
    </>
  )
  const inWorktree = newWorktree || git.worktree
  const env = (
    <>
      {inWorktree ? <FolderGit2Icon className="size-3.5 text-reason" /> : <MonitorIcon className="size-3.5 text-muted-foreground" />}
      {newWorktree ? "New worktree" : git.worktree ? "Worktree" : "Local"}
    </>
  )
  return (
    <>
      {git.repo && (
        <>
          {onRunIn ? (
            <RunInMenu cwd={cwd} newWorktree={!!newWorktree} onRunIn={onRunIn}>
              {env}
            </RunInMenu>
          ) : (
            <span className="flex shrink-0 items-center gap-1.5 font-medium text-foreground" title={git.worktree ? "A git worktree: its own branch and folder" : "Your checkout"}>
              {env}
            </span>
          )}
          <span className="h-3 w-px shrink-0 bg-line-strong" />
        </>
      )}
      {onPick ? (
        <button type="button" onClick={onPick} title={cwd || "Pick the folder the agent works in"} className="flex min-w-0 items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground">
          {folder}
        </button>
      ) : (
        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground" title={cwd || "Your home folder"}>
          {folder}
        </span>
      )}
      {git.branch && (
        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <GitBranchIcon className="size-3.5 shrink-0 text-faint" />
          <span className="max-w-48 truncate">{newWorktree ? `${prefix}…` : git.branch}</span>
        </span>
      )}
      <span className="ml-auto shrink-0 truncate text-faint">{hint}</span>
    </>
  )
}

/** Local, a new worktree, or one of the repository's existing worktrees. */
function RunInMenu({ cwd, newWorktree, onRunIn, children }: { cwd: string; newWorktree: boolean; onRunIn: (worktree: boolean, path?: string) => void; children: ReactNode }) {
  const [trees, setTrees] = useState<worktree.Worktree[]>([])
  const norm = (p: string) => p.toLowerCase().replace(/[\\/]+$/, "")
  const here = (p: string) => norm(p) === norm(cwd)
  const main = trees.find((t) => t.main)
  const others = trees.filter((t) => !t.main)
  return (
    <DropdownMenu modal={false} onOpenChange={(o) => o && void Worktrees(cwd).then(setTrees)}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="-mx-1.5 flex h-6 shrink-0 items-center gap-1.5 rounded-control px-1.5 font-medium text-foreground transition-colors hover:bg-white/6 data-[state=open]:bg-white/8">
          {children}
          <ChevronDownIcon className="size-3 text-faint" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="start" sideOffset={8} className="flex w-[320px] flex-col gap-0.5 rounded-surface p-1">
        <DropdownMenuLabel>Run in</DropdownMenuLabel>
        <RunInItem
          icon={<MonitorIcon />}
          label="Local"
          description={main ? `Edit ${main.path} directly` : "Edit this folder directly"}
          meta={main?.branch}
          selected={!newWorktree && (!main || here(main.path))}
          onSelect={() => onRunIn(false, main?.path)}
        />
        <RunInItem
          icon={<FolderGit2Icon className="text-reason" />}
          label="New worktree"
          description="Own branch and folder, merge back when done"
          selected={newWorktree}
          onSelect={() => onRunIn(true)}
        />
        {others.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Existing worktrees</DropdownMenuLabel>
            {others.map((t) => (
              <RunInItem key={t.path} icon={<GitBranchIcon />} label={t.branch || baseName(t.path)} selected={!newWorktree && here(t.path)} onSelect={() => onRunIn(false, t.path)} />
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RunInItem({ icon, label, description, meta, selected, onSelect }: { icon: ReactNode; label: string; description?: string; meta?: string; selected: boolean; onSelect: () => void }) {
  return (
    <DropdownMenuItem onSelect={onSelect} className={cn("items-start gap-2.5 px-2 py-1.5", selected && "glass-chip")}>
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-3.5">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate", selected && "font-medium")}>{label}</span>
        {description && <span className="truncate text-xs text-muted-foreground">{description}</span>}
      </span>
      {meta && <span className="mt-0.5 shrink-0 font-mono text-[11px] text-faint">{meta}</span>}
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">{selected && <CheckIcon className="size-4" />}</span>
    </DropdownMenuItem>
  )
}

const modeOptions = (p?: main.ProviderView) =>
  (p?.capabilities.permissionModes ?? []).map((m) => ({
    value: m.id,
    label: m.label,
    description: m.description,
    icon: modeIcon(m.id),
    danger: !!m.danger,
  }))

const pick = (options: { value: string }[], v: string) => (options.some((o) => o.value === v) ? v : (options[0]?.value ?? ""))
const pickModel = (p: main.ProviderView | undefined, id: string) => p?.models.find((m) => m.id === id) ?? p?.models[0]
/** An effort the model still offers, or "" (the agent's default). */
const keepEffort = (m: { efforts?: { id: string }[] } | undefined, effort: string) =>
  m?.efforts?.some((e) => e.id === effort) ? effort : ""

/** The footer's keyboard hint, following the send-key setting. */
function useSendHint() {
  const sendWith = useSettings((s) => s.sendWith)
  return sendWith === "enter" ? "Enter to send · Shift+Enter for a new line" : "Ctrl+Enter to send · Enter for a new line"
}

// The home composer remembers the last agent, model, mode and effort.
const PREFS = "lou.home"
interface Prefs {
  providerId?: string
  model?: string
  mode?: string
  effort?: string
}
/** The last-used choices, except that a default agent from settings wins
 * when the home screen opens, with that agent's saved defaults. */
function loadPrefs(): Prefs {
  let p: Prefs = {}
  try {
    p = JSON.parse(localStorage.getItem(PREFS) ?? "{}")
  } catch {
    // Fall through to the defaults.
  }
  const { defaultAgent, agents } = useSettings.getState()
  if (defaultAgent && defaultAgent !== p.providerId) p = fromDefaults(defaultAgent, agents[defaultAgent])
  return p
}

const fromDefaults = (providerId: string, d?: AgentDefaults): Prefs => ({
  providerId,
  model: d?.model ?? "",
  mode: d?.mode ?? "",
  effort: d?.effort ?? "",
})
function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS, JSON.stringify(p))
  } catch {
    // Storage can be unavailable; the defaults are fine.
  }
}

/** The home screen composer: pick an agent, model, reasoning, permissions
 * and folder, and the first message starts a new thread. */
export function HomeComposer({ text, onText }: { text: string; onText: (t: string) => void }) {
  const { providers, homeCwd, setHomeCwd, start } = useLou()
  const [prefs, setPrefs] = useState(loadPrefs)
  const [sending, setSending] = useState(false)
  const agentDefaults = useSettings((s) => s.agents)
  const runIn = useSettings((s) => s.runIn)
  const branchPrefix = useSettings((s) => s.branchPrefix)
  const [newWorktree, setNewWorktree] = useState(runIn === "worktree")
  const git = useGitInfo(homeCwd)
  const sendHint = useSendHint()

  const usable = providers.filter((p) => p.status.available)
  const provider =
    usable.find((p) => p.info.id === prefs.providerId) ?? usable.find((p) => p.info.kind !== "dev") ?? usable[0]
  const model = pickModel(provider, prefs.model ?? "")
  const modes = modeOptions(provider)
  const mode = pick(modes, prefs.mode ?? "")
  const effort = keepEffort(model, prefs.effort ?? "")

  const update = (next: Prefs) => {
    const p = { ...prefs, ...next }
    setPrefs(p)
    savePrefs(p)
  }

  const submit = async () => {
    const t = text.trim()
    if (!t || !provider || sending) return
    setSending(true)
    const ok = await start(
      { providerId: provider.info.id, model: model?.id ?? "", permissionMode: mode, effort, cwd: homeCwd, title: "", worktree: newWorktree && git.repo, worktreeFrom: t, branchPrefix },
      t,
    )
    setSending(false)
    if (ok) onText("")
  }

  return (
    <ComposerFrame
      tall
      text={text}
      onText={onText}
      onSubmit={submit}
      disabled={!provider}
      placeholder={provider ? "Ask lou to build, fix or explain anything…" : "No agents available yet. Install Claude Code to get started."}
      tools={
        <>
          <ModelPicker
            side="bottom"
            providers={providers}
            providerId={provider?.info.id ?? ""}
            model={model?.id ?? ""}
            onChange={(pid, m) =>
              pid === provider?.info.id
                ? update({ model: m, effort: keepEffort(pickModel(provider, m), effort) })
                : update({ ...fromDefaults(pid, agentDefaults[pid]), model: m })
            }
          />
          <ReasoningMenu side="bottom" model={model} value={effort} onChange={(e) => update({ effort: e })} />
          <PickerMenu title="Permissions" side="bottom" icon={modeIcon(mode)} value={mode} options={modes} onChange={(v) => update({ mode: v })} />
        </>
      }
      action={<SendButton stop={false} disabled={!provider || sending || !text.trim()} />}
      footer={
        <WorkspaceBar
          cwd={homeCwd}
          hint={sendHint}
          newWorktree={newWorktree && git.repo}
          onRunIn={(wt, path) => {
            setNewWorktree(wt)
            if (path) setHomeCwd(path)
          }}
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
  const sendHint = useSendHint()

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

  const model = pickModel(provider, thread.model)
  const modes = modeOptions(provider)
  const mode = pick(modes, thread.permissionMode)
  const effort = keepEffort(model, thread.effort)

  return (
    <ComposerFrame
      text={text}
      onText={onText}
      onSubmit={submit}
      inputRef={input}
      placeholder={stop ? "Working… press Esc to stop" : "Ask a follow-up"}
      tools={
        <>
          <ModelPicker
            lockAgent
            providers={provider ? [provider] : []}
            providerId={thread.providerId}
            model={model?.id ?? thread.model}
            disabled={running}
            onChange={(_, m) => void updateSettings({ model: m, effort: keepEffort(pickModel(provider, m), effort) })}
          />
          <ReasoningMenu model={model} value={effort} disabled={running} onChange={(e) => void updateSettings({ effort: e })} />
          <PickerMenu title="Permissions" icon={modeIcon(mode)} value={mode} options={modes} disabled={running} onChange={(v) => void updateSettings({ permissionMode: v })} />
        </>
      }
      action={<SendButton stop={stop} disabled={!stop && (running || !text.trim())} />}
      footer={<WorkspaceBar cwd={thread.cwd} hint={stop ? "Esc to stop" : sendHint} />}
    />
  )
}
