import { useEffect, useState } from "react"
import { FolderGit2Icon, MonitorIcon } from "lucide-react"

import { WorktreeRoot } from "../../../wailsjs/go/main/App"
import { useSettings } from "@/lib/settings"
import { Field, Row, Section, Segmented } from "./controls"

export function WorktreesPage() {
  const s = useSettings()
  const [root, setRoot] = useState("")
  const [prefix, setPrefix] = useState(s.branchPrefix)
  useEffect(() => void WorktreeRoot().then(setRoot), [])

  // Branch names can't hold spaces and most punctuation; keep it simple.
  const clean = (v: string) => v.replace(/[^A-Za-z0-9._/-]/g, "")

  return (
    <>
      <Section title="New threads">
        <Row label="Run in" description="Where new threads work. You can switch for each thread under the composer.">
          <Segmented
            value={s.runIn}
            onChange={(v) => s.set({ runIn: v })}
            options={[
              { value: "local", label: <><MonitorIcon className="size-3" />Local</> },
              { value: "worktree", label: <><FolderGit2Icon className="size-3" />Worktree</> },
            ]}
          />
        </Row>
      </Section>
      <Section title="Worktree setup">
        <Row label="Location" description="Each repository gets a folder here, one worktree per thread.">
          <Field width="w-72" title={root}>
            {root || "…"}
          </Field>
        </Row>
        <Row label="Branch prefix" description="Branches are named prefix + the first words of your message.">
          <input
            value={prefix}
            onChange={(e) => setPrefix(clean(e.target.value))}
            onBlur={() => s.set({ branchPrefix: prefix })}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            spellCheck={false}
            className="h-[30px] w-60 shrink-0 rounded-control border border-line bg-black/20 px-2.5 font-mono text-xs text-foreground outline-none focus:border-line-strong"
          />
        </Row>
      </Section>
    </>
  )
}
