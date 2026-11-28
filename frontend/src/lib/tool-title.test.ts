import { describe, expect, it } from "vitest"

import { toolTitle } from "./tool-title"

const bash = { kind: "command", name: "Bash", title: "npm test" }
const edit = { kind: "file_change", name: "Edit", title: "app.ts" }

describe("toolTitle", () => {
  it("uses tense for running and done", () => {
    expect(toolTitle(bash, "in_progress")).toBe("Running npm test")
    expect(toolTitle(bash, "completed")).toBe("Ran npm test")
    expect(toolTitle(edit, "in_progress")).toBe("Editing app.ts")
    expect(toolTitle(edit, "completed")).toBe("Edited app.ts")
  })

  it("says when it is waiting for approval", () => {
    expect(toolTitle(bash, "in_progress", true)).toBe("Waiting to run npm test")
    expect(toolTitle(edit, "in_progress", true)).toBe("Waiting to edit app.ts")
  })

  it("distinguishes creating a file from editing one", () => {
    expect(toolTitle({ ...edit, name: "Write" }, "completed", false, true)).toBe("Created app.ts")
  })

  it("reports failure and denial", () => {
    expect(toolTitle(bash, "failed")).toBe("Failed to run npm test")
    expect(toolTitle(bash, "declined")).toBe("Denied: run npm test")
  })

  it("falls back to the tool name and a generic verb", () => {
    expect(toolTitle({ kind: "other", name: "Task", title: "" }, "completed")).toBe("Ran Task")
    expect(toolTitle({ kind: "mcp", name: "mcp__gh__issue", title: "gh › issue" }, "in_progress")).toBe("Calling gh › issue")
  })
})
