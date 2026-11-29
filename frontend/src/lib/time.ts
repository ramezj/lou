/** A compact "how long ago" label for lists: now, 5m, 3h, 2d, 6w, 1y. */
export function timeAgo(when: string | number | Date, now: Date = new Date()): string {
  const t = new Date(when).getTime()
  if (Number.isNaN(t)) return ""
  const s = Math.max(0, (now.getTime() - t) / 1000)
  if (s < 60) return "now"
  const m = s / 60
  if (m < 60) return `${Math.floor(m)}m`
  const h = m / 60
  if (h < 24) return `${Math.floor(h)}h`
  const d = h / 24
  if (d < 7) return `${Math.floor(d)}d`
  if (d < 365) return `${Math.floor(d / 7)}w`
  return `${Math.floor(d / 365)}y`
}

/** The sidebar's heading for a thread last active at `when`: Today,
 * Yesterday, Previous 7 days, or Older. Days are local calendar days. */
export function dayGroup(when: string | number | Date, now: Date = new Date()): string {
  const t = new Date(when)
  if (Number.isNaN(t.getTime())) return "Older"
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((day(now) - day(t)) / 86_400_000)
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 7) return "Previous 7 days"
  return "Older"
}
