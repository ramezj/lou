import { useEffect, useState } from "react"
import { FolderOpenIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { DataInfo, DeleteAllThreads, OpenDataFolder } from "../../../wailsjs/go/main/App"
import { main } from "../../../wailsjs/go/models"
import { useLou } from "@/lib/store"
import { Button, Field, Row, Section } from "./controls"

const size = (b: number) => (b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)

export function DataPage() {
  const [info, setInfo] = useState<main.DataInfo>()
  const [confirming, setConfirming] = useState(false)
  const refreshThreads = useLou((s) => s.refreshThreads)
  const goHome = useLou((s) => s.goHome)

  const load = () => void DataInfo().then(setInfo).catch(() => setInfo(undefined))
  useEffect(load, [])

  return (
    <>
      <Section title="Threads">
        <Row label="Database" description={info ? `${info.threads} threads · ${size(info.bytes)}` : undefined}>
          <div className="flex shrink-0 items-center gap-1.5">
            <Field width="w-72" title={info?.path}>
              {info?.path ?? "…"}
            </Field>
            <Button onClick={() => void OpenDataFolder().catch((e) => toast.error("Couldn't open the folder", { description: String(e) }))}>
              <FolderOpenIcon />
              Open
            </Button>
          </div>
        </Row>
      </Section>
      <Section title="Danger zone">
        <Row label="Delete all threads" description="Removes every thread and its history from this computer. This can't be undone.">
          {confirming ? (
            <div className="flex shrink-0 items-center gap-1.5">
              <Button onClick={() => setConfirming(false)}>Cancel</Button>
              <Button
                danger
                onClick={async () => {
                  try {
                    await DeleteAllThreads()
                    goHome()
                    toast.success("All threads deleted")
                  } catch (e) {
                    toast.error("Deleting threads failed", { description: String(e) })
                  }
                  setConfirming(false)
                  await refreshThreads()
                  load()
                }}
              >
                <Trash2Icon />
                Delete {info?.threads ?? ""} threads
              </Button>
            </div>
          ) : (
            <Button danger disabled={!info?.threads} onClick={() => setConfirming(true)}>
              <Trash2Icon />
              Delete all…
            </Button>
          )}
        </Row>
      </Section>
    </>
  )
}
