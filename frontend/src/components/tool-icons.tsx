import {
  CheckIcon,
  FileEditIcon,
  FileTextIcon,
  GlobeIcon,
  LoaderIcon,
  PlugIcon,
  SearchIcon,
  TerminalIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react"

const toolIcons: Record<string, typeof WrenchIcon> = {
  command: TerminalIcon,
  file_change: FileEditIcon,
  read: FileTextIcon,
  search: SearchIcon,
  web: GlobeIcon,
  mcp: PlugIcon,
}

/** The icon for a canonical tool kind. */
export function toolIcon(kind: string) {
  return toolIcons[kind] ?? WrenchIcon
}

export function StatusIcon({ status }: { status: string }) {
  if (status === "in_progress") return <LoaderIcon className="size-3.5 animate-spin text-muted-foreground" />
  if (status === "completed") return <CheckIcon className="size-3.5 text-emerald-500" />
  return <XIcon className="size-3.5 text-destructive" />
}
