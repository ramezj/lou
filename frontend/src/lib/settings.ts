import { create } from "zustand"

/** Defaults for new threads with one agent. Empty means the agent's own. */
export interface AgentDefaults {
  model?: string
  effort?: string
  mode?: string
}

/** lou's preferences. They live in this window's localStorage: nothing
 * here needs the backend, and losing them only resets to defaults. */
export interface Settings {
  /** Which key sends; the other combination adds a line. */
  sendWith: "enter" | "mod-enter"
  /** The agent new threads start with; "" picks the first ready one. */
  defaultAgent: string
  /** The folder new threads start in; "" is the home folder. */
  defaultCwd: string
  agents: Record<string, AgentDefaults>
  /** Whether reasoning in a thread starts folded away. */
  thinking: "collapsed" | "expanded"
  showUsage: boolean
  /** Lets the desktop show through the window (Windows Acrylic, macOS
   * vibrancy), or keeps it solid. */
  translucent: boolean
  /** The accent used for reasoning and focus. */
  accent: string
  /** Where new threads work: the folder itself, or a new git worktree. */
  runIn: "local" | "worktree"
  /** Starts the branch name of each new worktree. */
  branchPrefix: string
  /** Interface text size in px. 13 is the design size; the whole window
   * zooms in proportion. */
  textSize: number
}

export const defaults: Settings = {
  sendWith: "enter",
  defaultAgent: "",
  defaultCwd: "",
  agents: {},
  thinking: "collapsed",
  showUsage: true,
  translucent: true,
  accent: "#8fa8ff",
  textSize: 13,
  runIn: "local",
  branchPrefix: "lou/",
}

export const accents = ["#8fa8ff", "#6ccb8e", "#f2c46d", "#f07178", "#c4a7ff", "#f2f2f3"]

const KEY = "lou.settings"

/** Reads saved settings, keeping defaults for anything missing or invalid. */
export function load(raw: string | null): Settings {
  try {
    const saved = JSON.parse(raw ?? "{}")
    if (typeof saved !== "object" || saved === null) return { ...defaults }
    const out = { ...defaults }
    for (const k of Object.keys(defaults) as (keyof Settings)[]) {
      if (k in saved && typeof saved[k] === typeof defaults[k]) (out as Record<string, unknown>)[k] = saved[k]
    }
    return out
  } catch {
    return { ...defaults }
  }
}

interface SettingsState extends Settings {
  set(patch: Partial<Settings>): void
  setAgent(id: string, patch: AgentDefaults): void
  reset(): void
}

const read = () => {
  try {
    return load(localStorage.getItem(KEY))
  } catch {
    return { ...defaults }
  }
}

const save = (s: Settings) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Not saved; the defaults come back next time.
  }
}

const pick = (s: SettingsState): Settings => {
  const out = {} as Record<string, unknown>
  for (const k of Object.keys(defaults)) out[k] = s[k as keyof Settings]
  return out as unknown as Settings
}

export const useSettings = create<SettingsState>((set, get) => ({
  ...read(),
  set(patch) {
    set(patch)
    save(pick(get()))
  },
  setAgent(id, patch) {
    const agents = { ...get().agents, [id]: { ...get().agents[id], ...patch } }
    set({ agents })
    save(pick(get()))
  },
  reset() {
    set({ ...defaults })
    save(defaults)
  },
}))
