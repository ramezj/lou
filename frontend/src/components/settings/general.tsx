import { FolderOpenIcon } from "lucide-react"

import { PickDirectory } from "../../../wailsjs/go/main/App"
import { AgentLogo } from "@/components/agent-logo"
import { useSettings } from "@/lib/settings"
import { useLou } from "@/lib/store"
import { Button, Field, Row, Section, Segmented, Select } from "./controls"

export function GeneralPage() {
  const s = useSettings()
  const providers = useLou((st) => st.providers)
  const ready = providers.filter((p) => p.status.available && p.info.kind !== "dev")

  return (
    <>
      <Section title="Composer">
        <Row label="Send message with" description="The other combination adds a new line.">
          <Segmented
            value={s.sendWith}
            onChange={(v) => s.set({ sendWith: v })}
            options={[
              { value: "enter", label: <span className="font-mono">Enter</span> },
              { value: "mod-enter", label: <span className="font-mono">Ctrl+Enter</span> },
            ]}
          />
        </Row>
        <Row label="Default agent" description="Used for new threads. Each thread keeps its own.">
          <Select
            value={s.defaultAgent}
            onChange={(v) => s.set({ defaultAgent: v })}
            options={[
              { value: "", label: "Last used" },
              ...ready.map((p) => ({ value: p.info.id, label: p.info.name, icon: <AgentLogo id={p.info.id} className="size-3.5" /> })),
            ]}
          />
        </Row>
        <Row label="Default folder" description="Where new threads start when you don't pick one.">
          <div className="flex shrink-0 items-center gap-1.5">
            <Field title={s.defaultCwd || "Your home folder"}>{s.defaultCwd || "Home folder"}</Field>
            <Button
              onClick={async () => {
                const dir = await PickDirectory()
                if (dir) s.set({ defaultCwd: dir })
              }}
            >
              <FolderOpenIcon />
              Browse
            </Button>
          </div>
        </Row>
      </Section>
    </>
  )
}
