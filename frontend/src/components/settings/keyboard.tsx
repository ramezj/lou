import { useSettings } from "@/lib/settings"
import { Keys, Row, Section } from "./controls"

const mod = /Mac/i.test(navigator.userAgent) ? "⌘" : "Ctrl"

export function KeyboardPage() {
  const sendWith = useSettings((s) => s.sendWith)
  const send = sendWith === "enter" ? ["Enter"] : [mod, "Enter"]
  const newline = sendWith === "enter" ? ["Shift", "Enter"] : ["Enter"]
  const groups: [string, [string, string[]][]][] = [
    [
      "Threads",
      [
        ["New thread", [mod, "N"]],
        ["Search threads", [mod, "K"]],
      ],
    ],
    [
      "Composer",
      [
        ["Send", send],
        ["New line", newline],
        ["Stop the running turn", ["Esc"]],
      ],
    ],
    [
      "App",
      [
        ["Settings", [mod, ","]],
        ["Show or hide the sidebar", [mod, "B"]],
      ],
    ],
  ]
  return (
    <>
      {groups.map(([title, rows]) => (
        <Section key={title} title={title}>
          {rows.map(([label, keys]) => (
            <Row key={label} label={label} className="min-h-11 py-2">
              <Keys keys={keys} />
            </Row>
          ))}
        </Section>
      ))}
    </>
  )
}
