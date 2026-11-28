// Picks a highlighter language for a file path.

const byExtension: Record<string, string> = {
  css: "css",
  go: "go",
  htm: "html",
  html: "html",
  js: "javascript",
  json: "json",
  jsonl: "json",
  jsx: "jsx",
  md: "markdown",
  mjs: "javascript",
  ps1: "powershell",
  py: "python",
  rs: "rust",
  sh: "bash",
  sql: "sql",
  toml: "toml",
  ts: "typescript",
  tsx: "tsx",
  yaml: "yaml",
  yml: "yaml",
}

/** The last element of a path, for both / and \ separators. */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "")
  return trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1)
}

/** The highlighter language for a file, or "" if unknown. */
export function languageForPath(path: string): string {
  const name = baseName(path).toLowerCase()
  const dot = name.lastIndexOf(".")
  return dot < 0 ? "" : (byExtension[name.slice(dot + 1)] ?? "")
}
