import { create } from "zustand"
import { toast } from "sonner"

import {
  CreateThread,
  DeleteThread,
  Interrupt,
  ListProviders,
  ListThreads,
  RefreshProviders,
  RespondApproval,
  SendMessage,
  UpdateThreadSettings,
  ThreadEvents,
} from "../../wailsjs/go/main/App"
import { agent, main, store, threads } from "../../wailsjs/go/models"
import { EventsOn } from "../../wailsjs/runtime/runtime"
import { applyBatch, replay, type ThreadView } from "./events"
import { useSettings } from "./settings"

const fail = (what: string) => (err: unknown) => {
  toast.error(`${what} failed`, { description: String(err) })
}

interface State {
  providers: main.ProviderView[]
  threads: store.Thread[]
  /** The open thread; undefined shows the home screen. */
  selectedId?: string
  /** The folder the home composer will start a thread in. */
  homeCwd: string
  views: Record<string, ThreadView>
  /** The open settings page; undefined when settings are closed. */
  settingsPage?: string

  init(): Promise<void>
  refreshThreads(): Promise<void>
  /** Checks every agent again, e.g. after installing or signing in. */
  refreshProviders(): Promise<void>
  select(id: string): Promise<void>
  goHome(cwd?: string): void
  setHomeCwd(cwd: string): void
  /** Creates a thread and sends its first message. */
  start(nt: Omit<threads.NewThread, "convertValues">, text: string): Promise<boolean>
  remove(id: string): Promise<void>
  send(text: string): Promise<void>
  interrupt(): Promise<void>
  /** Changes the open thread's model, permission mode or reasoning effort;
   * fields left out keep their current value. */
  updateSettings(next: { model?: string; permissionMode?: string; effort?: string }): Promise<void>
  respond(approvalId: string, decision: string, message?: string): Promise<void>
  openSettings(page?: string): void
  closeSettings(): void
}

let unsubscribe: (() => void) | undefined

export const useLou = create<State>((set, get) => ({
  providers: [],
  threads: [],
  homeCwd: useSettings.getState().defaultCwd,
  views: {},

  async init() {
    unsubscribe?.()

    // Streaming sends one event per token. Applying each separately would
    // re-render per token, so events are queued and applied once per frame.
    let queue: agent.Event[] = []
    let scheduled = false
    const flush = () => {
      scheduled = false
      const batch = queue
      queue = []
      set((s) => ({ views: applyBatch(s.views, batch) }))
      // Titles and ordering change as threads progress.
      if (batch.some((e) => e.kind === "turn.completed" || e.kind === "session.started")) void get().refreshThreads()
    }
    unsubscribe = EventsOn("thread:event", (e: agent.Event) => {
      queue.push(e)
      if (!scheduled) {
        scheduled = true
        requestAnimationFrame(flush)
      }
    })
    const [providers, list] = await Promise.all([ListProviders(), ListThreads()])
    set({ providers, threads: list })
  },

  async refreshProviders() {
    try {
      set({ providers: await RefreshProviders() })
    } catch (err) {
      fail("Checking agents")(err)
    }
  },

  async refreshThreads() {
    set({ threads: await ListThreads() })
  },

  async select(id) {
    set({ selectedId: id })
    if (get().views[id]) return
    const events = await ThreadEvents(id).catch((err) => {
      fail("Loading thread")(err)
      return []
    })
    // Merge with any live events that arrived while history was loading.
    set((s) => {
      let v = replay(events)
      const live = s.views[id]
      if (live) v = { ...v, ...live, order: [...new Set([...v.order, ...live.order])], items: { ...v.items, ...live.items } }
      return { views: { ...s.views, [id]: v } }
    })
  },

  goHome(cwd) {
    set((s) => ({ selectedId: undefined, homeCwd: cwd ?? s.homeCwd }))
  },

  setHomeCwd(cwd) {
    set({ homeCwd: cwd })
  },

  async start(nt, text) {
    try {
      const t = await CreateThread(threads.NewThread.createFrom(nt))
      await get().refreshThreads()
      await get().select(t.id)
      await SendMessage(t.id, text)
      return true
    } catch (err) {
      fail("Starting thread")(err)
      return false
    }
  },

  async remove(id) {
    try {
      await DeleteThread(id)
      set((s) => {
        const { [id]: _, ...views } = s.views
        return { views, selectedId: s.selectedId === id ? undefined : s.selectedId }
      })
      await get().refreshThreads()
    } catch (err) {
      fail("Deleting thread")(err)
    }
  },

  async send(text) {
    const id = get().selectedId
    if (!id) return
    await SendMessage(id, text).catch(fail("Sending"))
  },

  async interrupt() {
    const id = get().selectedId
    if (id) await Interrupt(id).catch(fail("Stopping"))
  },

  async updateSettings(next) {
    const t = get().threads.find((t) => t.id === get().selectedId)
    if (!t) return
    try {
      await UpdateThreadSettings(t.id, next.model ?? t.model, next.permissionMode ?? t.permissionMode, next.effort ?? t.effort)
      await get().refreshThreads()
    } catch (err) {
      fail("Changing settings")(err)
    }
  },

  async respond(approvalId, decision, message) {
    const id = get().selectedId
    if (!id) return
    await RespondApproval(id, approvalId, agent.Decision.createFrom({ kind: decision, message })).catch(fail("Answering"))
  },

  openSettings(page = "general") {
    set({ settingsPage: page })
  },

  closeSettings() {
    set({ settingsPage: undefined })
  },
}))
