import { useState } from "react"
import { FolderOpenIcon, MessageSquareIcon, PlusIcon, Trash2Icon } from "lucide-react"

import { PickDirectory } from "../../wailsjs/go/main/App"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useLou } from "@/lib/store"
import { cn } from "@/lib/utils"
import { isMac } from "@/components/window-controls"

export function Sidebar() {
  const { threads, selectedId, select, remove, providers } = useLou()
  const providerName = (id: string) => providers.find((p) => p.info.id === id)?.info.name ?? id

  return (
    <aside className="glass-pane flex w-64 shrink-0 flex-col text-sidebar-foreground">
      <div data-drag className={cn("flex items-center justify-between px-4 py-3", isMac && "pt-10")}>
        <span className="text-lg font-semibold tracking-tight">lou</span>
        <NewThreadDialog />
      </div>
      <nav className="flex-1 overflow-y-auto px-2 pb-2">
        {threads.length === 0 && (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">No threads yet.</p>
        )}
        {threads.map((t) => (
          <div
            key={t.id}
            role="button"
            tabIndex={0}
            onClick={() => select(t.id)}
            onKeyDown={(e) => e.key === "Enter" && select(t.id)}
            className={cn(
              "group flex cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-white/5",
              t.id === selectedId && "glass-chip hover:bg-transparent",
            )}
          >
            <MessageSquareIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className="truncate">{t.title}</div>
              <div className="truncate text-xs text-muted-foreground">
                {providerName(t.providerId)}
                {t.model ? ` · ${t.model}` : ""}
              </div>
            </div>
            <button
              aria-label="Delete thread"
              className="opacity-0 transition-opacity group-hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation()
                void remove(t.id)
              }}
            >
              <Trash2Icon className="size-3.5 text-muted-foreground hover:text-destructive" />
            </button>
          </div>
        ))}
      </nav>
    </aside>
  )
}

function NewThreadDialog() {
  const { providers, create } = useLou()
  const [open, setOpen] = useState(false)
  const available = providers.filter((p) => p.status.available)
  const [providerId, setProviderId] = useState("")
  const [model, setModel] = useState("")
  const [mode, setMode] = useState("")
  const [cwd, setCwd] = useState("")

  const provider = providers.find((p) => p.info.id === providerId) ?? available[0]
  const models = provider?.models ?? []
  const modes = provider?.capabilities.permissionModes ?? []

  const submit = async () => {
    if (!provider) return
    await create({
      providerId: provider.info.id,
      model: model || models[0]?.id || "",
      permissionMode: mode || modes[0]?.id || "",
      cwd,
      title: "",
    })
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="New thread">
          <PlusIcon />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New thread</DialogTitle>
          <DialogDescription>Pick an agent, a model and the folder it works in.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label>Provider</Label>
            <Select
              value={provider?.info.id ?? ""}
              onValueChange={(v) => {
                setProviderId(v)
                setModel("")
                setMode("")
              }}
            >
              <SelectTrigger className="w-full"><SelectValue placeholder="No providers available" /></SelectTrigger>
              <SelectContent>
                {providers.map((p) => (
                  <SelectItem key={p.info.id} value={p.info.id} disabled={!p.status.available}>
                    {p.info.name}
                    {!p.status.available && p.status.message ? ` (${p.status.message})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {models.length > 0 && (
            <div className="grid gap-2">
              <Label>Model</Label>
              <Select value={model || models[0].id} onValueChange={setModel}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {models.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {modes.length > 0 && (
            <div className="grid gap-2">
              <Label>Permissions</Label>
              <Select value={mode || modes[0].id} onValueChange={setMode}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {modes.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor="cwd">Project folder</Label>
            <div className="flex gap-2">
              <Input id="cwd" value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="C:\path\to\project" />
              <Button
                variant="outline"
                size="icon"
                aria-label="Browse"
                onClick={async () => {
                  const dir = await PickDirectory()
                  if (dir) setCwd(dir)
                }}
              >
                <FolderOpenIcon />
              </Button>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={!provider}>Create thread</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
