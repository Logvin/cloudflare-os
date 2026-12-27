import { USAGE_WARNING_RATIO } from '@gadgets/workshop-shared/api'
import { formatUsd } from './format'

type Props = {
  /** Spent in the period, or null when analytics can't be read. */
  spent: number | null
  /** The limit for the period, or null for none. */
  limit: number | null
  label: string
}

/**
 * One period's spend against its limit: the amount, and under a limit a thin bar that turns to the
 * warning color at 80% and the danger color at 100%, always with the words saying so.
 */
export function SpendCell({ spent, limit, label }: Props) {
  if (spent === null) {
    return <span className="text-xs text-kumo-subtle">{limit === null ? '—' : `limit ${formatUsd(limit)}`}</span>
  }
  if (limit === null) {
    return <span className="text-sm tabular-nums text-kumo-default">{formatUsd(spent)}</span>
  }
  const ratio = limit === 0 ? 1 : Math.min(spent / limit, 1)
  const reached = spent >= limit
  const warning = !reached && spent >= limit * USAGE_WARNING_RATIO
  const tone = reached ? 'bg-kumo-danger' : warning ? 'bg-kumo-warning' : 'bg-kumo-brand'
  return (
    <div className="min-w-[110px] space-y-1">
      <div className="flex items-baseline gap-1 text-sm tabular-nums">
        <span className="text-kumo-default">{formatUsd(spent)}</span>
        <span className="text-xs text-kumo-subtle">/ {formatUsd(limit)}</span>
      </div>
      <div
        className="h-1 w-full overflow-hidden rounded-full bg-kumo-tint"
        role="meter"
        aria-label={`${label} spend`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={spent}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(ratio * 100, spent > 0 ? 3 : 0)}%` }} />
      </div>
      {(reached || warning) && (
        <p className={`text-[11px] ${reached ? 'text-kumo-danger' : 'text-kumo-warning'}`}>
          {reached ? 'Limit reached' : 'Near limit'}
        </p>
      )}
    </div>
  )
}
