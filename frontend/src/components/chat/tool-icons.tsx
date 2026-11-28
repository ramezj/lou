import {
  FileEditIcon,
  FilePlusIcon,
  FileTextIcon,
  GlobeIcon,
  PlugIcon,
  SearchIcon,
  TerminalIcon,
  WrenchIcon,
} from "lucide-react"

const icons: Record<string, typeof WrenchIcon> = {
  command: TerminalIcon,
  file_change: FileEditIcon,
  read: FileTextIcon,
  search: SearchIcon,
  web: GlobeIcon,
  mcp: PlugIcon,
}

/** The icon for a canonical tool kind. */
export function toolIcon(kind: string, created = false) {
  if (kind === "file_change" && created) return FilePlusIcon
  return icons[kind] ?? WrenchIcon
}
