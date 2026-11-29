import { useEffect, useState } from "react"

import { GitInfo } from "../../wailsjs/go/main/App"
import { gitinfo } from "../../wailsjs/go/models"

const none = gitinfo.Info.createFrom({ repo: false, branch: "", worktree: false })

/** The git branch of `dir` and whether it is a worktree. It is read when
 * the folder changes and again when the window regains focus, since you may
 * switch branches in another app. */
export function useGitInfo(dir: string): gitinfo.Info {
  const [info, setInfo] = useState(none)
  useEffect(() => {
    let live = true
    const read = () => {
      if (!dir) return setInfo(none)
      GitInfo(dir)
        .then((i) => live && setInfo(i))
        .catch(() => live && setInfo(none))
    }
    read()
    window.addEventListener("focus", read)
    return () => {
      live = false
      window.removeEventListener("focus", read)
    }
  }, [dir])
  return info
}
