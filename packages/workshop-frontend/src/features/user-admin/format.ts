// Formatting for the Users page: dollars that stay readable from fractions of a cent up, compact
// counts, and short relative times.

/** A dollar amount: cents for $1 and up, more precision below, "<$0.0001" for dust. */
export function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00'
  if (amount < 0.0001) return '<$0.0001'
  if (amount < 1) return `$${amount.toFixed(amount < 0.01 ? 4 : 3)}`
  return amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

/** A count in compact form: 950, 12.4K, 3.1M. */
export function formatCount(count: number): string {
  return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(count)
}

/** A share as a percent: "4.2%", or "0%" for none. */
export function formatPercent(part: number, whole: number): string {
  if (whole === 0 || part === 0) return '0%'
  const pct = (part / whole) * 100
  return `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`
}

/** How long ago `at` was: "just now", "5m ago", "3h ago", "2d ago", or a date. */
export function formatAgo(at: Date, now: Date = new Date()): string {
  const seconds = Math.max(0, (now.getTime() - at.getTime()) / 1000)
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  if (seconds < 30 * 86_400) return `${Math.floor(seconds / 86_400)}d ago`
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** The label for a report's user key: "Untagged" for requests that carried no user. */
export function userLabel(user: string): string {
  return user === '' ? 'Untagged' : user
}

/** A model id without its provider path: "@cf/zai-org/glm-5.3" -> "glm-5.3". */
export function shortModelName(model: string): string {
  const slash = model.lastIndexOf('/')
  return slash === -1 ? model : model.slice(slash + 1)
}
