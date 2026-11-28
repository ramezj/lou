// Human titles for tool calls: "Ran npm test", "Editing app.ts", …

import type { agent } from "../../wailsjs/go/models"

/** [base, while running, when done] per tool kind. */
const verbs: Record<string, [string, string, string]> = {
  command: ["run", "Running", "Ran"],
  file_change: ["edit", "Editing", "Edited"],
  create: ["create", "Creating", "Created"],
  read: ["read", "Reading", "Read"],
  search: ["search", "Searching", "Searched"],
  web: ["fetch", "Fetching", "Fetched"],
  mcp: ["call", "Calling", "Called"],
}

/** The title for a tool line.
 * @param waiting the tool is blocked on the user's approval
 * @param created a file_change creates a new file */
export function toolTitle(
  tool: Pick<agent.ToolCall, "kind" | "name" | "title">,
  status: string,
  waiting = false,
  created = false,
): string {
  const subject = tool.title || tool.name
  const [base, running, done] = verbs[tool.kind === "file_change" && created ? "create" : tool.kind] ?? verbs.command
  if (waiting) return `Waiting to ${base} ${subject}`
  switch (status) {
    case "in_progress":
      return `${running} ${subject}`
    case "failed":
      return `Failed to ${base} ${subject}`
    case "declined":
      return `Denied: ${base} ${subject}`
    default:
      return `${done} ${subject}`
  }
}
