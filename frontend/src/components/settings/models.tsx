import { AgentLogo } from "@/components/agent-logo"
import { EffortBars, barsFor } from "@/components/chat/reasoning-menu"
import { useSettings } from "@/lib/settings"
import { useLou } from "@/lib/store"
import { Row, Section, Segmented, Select, Toggle } from "./controls"

export function ModelsPage() {
  const s = useSettings()
  const all = useLou((st) => st.providers)
  const providers = all.filter((p) => p.status.available && p.info.kind !== "dev")

  return (
    <>
      {providers.map((p) => {
        const d = s.agents[p.info.id] ?? {}
        const model = p.models.find((m) => m.id === d.model) ?? p.models[0]
        const efforts = model?.efforts ?? []
        const effort = efforts.some((e) => e.id === d.effort) ? d.effort! : ""
        return (
          <Section key={p.info.id} title={p.info.name} icon={<AgentLogo id={p.info.id} className="size-3.5" />}>
            <Row label="Default model">
              <Select
                value={model?.id ?? ""}
                onChange={(v) => s.setAgent(p.info.id, { model: v, effort: "" })}
                options={p.models.map((m) => ({ value: m.id, label: m.name, description: m.description, icon: <AgentLogo id={p.info.id} className="size-3.5" /> }))}
              />
            </Row>
            <Row label="Reasoning" description={efforts.length ? "Effort for new threads. Change it per thread from the composer." : "This model doesn't take a reasoning level."}>
              {efforts.length > 0 && (
                <Select
                  value={effort}
                  onChange={(v) => s.setAgent(p.info.id, { effort: v })}
                  options={[
                    ...(model?.defaultEffort ? [] : [{ value: "", label: "Auto", description: "Let the agent decide", icon: <EffortBars on={0} /> }]),
                    ...efforts.map((e) => ({
                      value: e.id === model?.defaultEffort ? "" : e.id,
                      label: e.id === model?.defaultEffort ? `${e.label} (default)` : e.label,
                      description: e.description,
                      icon: <EffortBars on={barsFor(efforts, e.id)} />,
                    })),
                  ]}
                />
              )}
            </Row>
          </Section>
        )
      })}
      <Section title="In threads">
        <Row label="Reasoning" description="Show the model's thinking open as it streams, or fold it away.">
          <Segmented value={s.thinking} onChange={(v) => s.set({ thinking: v })} options={[{ value: "collapsed", label: "Collapsed" }, { value: "expanded", label: "Expanded" }]} />
        </Row>
        <Row label="Token usage" description="Above the composer while a turn runs.">
          <Toggle label="Token usage" checked={s.showUsage} onChange={(v) => s.set({ showUsage: v })} />
        </Row>
      </Section>
    </>
  )
}
