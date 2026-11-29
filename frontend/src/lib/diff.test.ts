import { describe, expect, it } from "vitest"

import { diffStrings, fileChangeDiffs, parseUnified } from "./diff"

const kinds = (lines: { kind: string }[]) => lines.map((l) => l.kind).join(",")

describe("diffStrings", () => {
  it("marks removed and added lines", () => {
    const lines = diffStrings("a\nb\nc\n", "a\nB\nc\n")
    expect(lines).toEqual([
      { kind: "ctx", text: "a" },
      { kind: "del", text: "b" },
      { kind: "add", text: "B" },
      { kind: "ctx", text: "c" },
    ])
  })

  it("collapses long unchanged runs into a gap", () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n") + "\n"
    const after = before.replace("line 10\n", "line ten\n")
    const lines = diffStrings(before, after, 2)
    expect(kinds(lines)).toBe("gap,ctx,ctx,del,add,ctx,ctx,gap")
    expect(lines[0].text).toBe("8 unchanged lines")
  })
})

describe("fileChangeDiffs", () => {
  it("handles Claude Code's Edit", () => {
    const [d] = fileChangeDiffs({
      kind: "file_change",
      input: { file_path: "src/app.ts", old_string: "const x = 1", new_string: "const x = 2" },
    })
    expect(d.path).toBe("src/app.ts")
    expect(d.added).toBe(1)
    expect(d.removed).toBe(1)
    expect(d.created).toBe(false)
  })

  it("handles MultiEdit with a separator between edits", () => {
    const [d] = fileChangeDiffs({
      kind: "file_change",
      input: { file_path: "a.go", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c", new_string: "d" }] },
    })
    expect(kinds(d.lines)).toBe("del,add,gap,del,add")
  })

  it("treats Write as a new file", () => {
    const [d] = fileChangeDiffs({ kind: "file_change", input: { file_path: "new.txt", content: "one\ntwo\n" } })
    expect(d.created).toBe(true)
    expect(d.added).toBe(2)
    expect(d.removed).toBe(0)
  })

  it("parses unified patches", () => {
    const [d] = fileChangeDiffs({
      kind: "file_change",
      paths: ["main.go"],
      input: { diff: "--- a/main.go\n+++ b/main.go\n@@ -1,2 +1,2 @@\n package main\n-var x = 1\n+var x = 2\n" },
    })
    expect(d.path).toBe("main.go")
    expect(kinds(d.lines)).toBe("gap,ctx,del,add")
  })

  it("returns nothing for other tools or unknown inputs", () => {
    expect(fileChangeDiffs({ kind: "command", input: { command: "ls" } })).toEqual([])
    expect(fileChangeDiffs({ kind: "file_change", input: { something: 1 } })).toEqual([])
  })
})

describe("parseUnified", () => {
  it("skips file headers", () => {
    expect(kinds(parseUnified("diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n+new\n"))).toBe("add")
  })
})

describe("canonical file changes", () => {
  it("shows one diff per change, as Codex sends them", () => {
    const diffs = fileChangeDiffs({
      kind: "file_change",
      changes: [
        { path: "hello.txt", kind: "update", diff: "@@ -1 +1 @@\n-hi\n\\ No newline at end of file\n+hello there\n" },
        { path: "notes.md", kind: "add", diff: "a\nb\n" },
      ],
    })
    expect(diffs.map((d) => d.path)).toEqual(["hello.txt", "notes.md"])
    expect(kinds(diffs[0].lines)).toBe("gap,del,add")
    expect(diffs[0].created).toBe(false)
    expect(diffs[1]).toMatchObject({ created: true, added: 2, removed: 0 })
  })

  it("diffs whole old and new texts, as ACP agents send them", () => {
    const diffs = fileChangeDiffs({
      kind: "file_change",
      changes: [
        { path: "a.txt", kind: "update", oldText: "one\ntwo\n", newText: "one\n2\n" },
        { path: "b.txt", kind: "add", newText: "x\n" },
      ],
    })
    expect(kinds(diffs[0].lines)).toBe("ctx,del,add")
    expect(diffs[1]).toMatchObject({ created: true, added: 1 })
  })

  it("names a renamed file by both paths", () => {
    const [d] = fileChangeDiffs({ kind: "file_change", changes: [{ path: "a.ts", kind: "update", movePath: "b.ts", diff: "" }] })
    expect(d.path).toBe("a.ts → b.ts")
  })
})
