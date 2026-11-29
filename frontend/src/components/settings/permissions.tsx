import { AgentLogo } from "@/components/agent-logo"
import { modeIcon } from "@/components/chat/picker-menu"
import { useSettings } from "@/lib/settings"
import { useLou } from "@/lib/store"
import { Row, Section, Select } from "./controls"

export function PermissionsPage() {
  const s = useSettings()
  const all = useLou((st) => st.providers)
  const providers = all.filter((p) => p.status.available && p.info.kind !== "dev")

  return (
    <Section title="Default mode for new threads">
      {providers.map((p) => {
        const modes = p.capabilities.permissionModes ?? []
        const mode = s.agents[p.info.id]?.mode
        const value = modes.some((m) => m.id === mode) ? mode! : (modes[0]?.id ?? "")
        return (
          <Row key={p.info.id} label={<span className="flex items-center gap-2.5"><AgentLogo id={p.info.id} className="size-3.5" />{p.info.name}</span>}>
            {modes.length ? (
              <Select
                value={value}
                onChange={(v) => s.setAgent(p.info.id, { mode: v })}
                options={modes.map((m) => ({
                  value: m.id,
                  label: m.label,
                  description: m.description,
                  icon: <span className={m.danger ? "text-destructive [&_svg]:size-3.5" : "text-muted-foreground [&_svg]:size-3.5"}>{modeIcon(m.id)}</span>,
                }))}
              />
            ) : (
              <span className="text-xs text-faint">Learned when a thread starts</span>
            )}
          </Row>
        )
      })}
    </Section>
  )
}
