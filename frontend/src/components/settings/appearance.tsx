import { CheckIcon } from "lucide-react"

import { canBeTranslucent } from "@/lib/appearance"
import { accents, useSettings } from "@/lib/settings"
import { cn } from "@/lib/utils"
import { Row, Section, Segmented, Toggle } from "./controls"

export function AppearancePage() {
  const s = useSettings()
  return (
    <>
      <Section title="Window">
        <Row
          label="See-through window"
          description={canBeTranslucent ? "Let your desktop show through the sidebar, softly blurred." : "Only available in lou's own window."}
        >
          <Toggle label="See-through window" checked={canBeTranslucent && s.translucent} onChange={(v) => s.set({ translucent: v })} />
        </Row>
        <Row label="Accent" description="Used for reasoning, approvals and what's running.">
          <div role="radiogroup" className="flex shrink-0 items-center gap-2">
            {accents.map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={s.accent === c}
                aria-label={c}
                onClick={() => s.set({ accent: c })}
                className={cn("flex size-[22px] items-center justify-center rounded-full border-[1.5px] transition-colors", s.accent === c ? "border-foreground" : "border-transparent hover:border-line-strong")}
              >
                <span className="flex size-3.5 items-center justify-center rounded-full" style={{ background: c }}>
                  {s.accent === c && <CheckIcon className="size-2.5 text-background" strokeWidth={3} />}
                </span>
              </button>
            ))}
          </div>
        </Row>
      </Section>
      <Section title="Text">
        <Row label="Interface size" description="Scales the whole window.">
          <Segmented value={s.textSize} onChange={(v) => s.set({ textSize: v })} options={[12, 13, 14, 15].map((n) => ({ value: n, label: String(n) }))} />
        </Row>
      </Section>
    </>
  )
}
