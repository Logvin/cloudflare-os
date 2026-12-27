import { Badge } from '@cloudflare/kumo'
import { Bell, Warning, WarningOctagon } from '@phosphor-icons/react'
import type { UsageAlert } from '@gadgets/workshop-shared/api'
import { WorkshopButton } from '../../components/WorkshopControls'
import { formatAgo, formatUsd } from './format'

type Props = {
  alerts: UsageAlert[]
  busy: boolean
  onAcknowledge: () => void
}

/** The most alerts listed before "and N more". */
const SHOWN = 8

/** Spend alerts, newest first: the unseen ones highlighted, with a way to mark them seen. */
export function UsageAlertsCard({ alerts, busy, onAcknowledge }: Props) {
  const unseen = alerts.filter((a) => !a.acknowledged).length
  if (alerts.length === 0) return null

  return (
    <div className="bg-kumo-elevated border border-kumo-line rounded-xl">
      <div className="flex items-center justify-between gap-3 border-b border-kumo-line px-5 py-3">
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-kumo-subtle" />
          <h2 className="text-sm font-medium text-kumo-default">Usage alerts</h2>
          {unseen > 0 && <Badge variant="warning">{unseen} new</Badge>}
        </div>
        {unseen > 0 && (
          <WorkshopButton className="!h-8" onClick={onAcknowledge} disabled={busy}>
            Mark all seen
          </WorkshopButton>
        )}
      </div>
      <ul className="divide-y divide-kumo-line">
        {alerts.slice(0, SHOWN).map((alert) => {
          const reached = alert.level === 'reached'
          const Icon = reached ? WarningOctagon : Warning
          return (
            <li key={alert.id} className={`flex items-start gap-3 px-5 py-3 ${alert.acknowledged ? 'opacity-60' : ''}`}>
              <Icon
                size={18}
                weight="fill"
                className={`mt-0.5 flex-shrink-0 ${reached ? 'text-kumo-danger' : 'text-kumo-warning'}`}
                aria-hidden
              />
              <div className="min-w-0 flex-1 text-sm">
                <p className="text-kumo-default">
                  <span className="font-medium">{alert.user}</span>{' '}
                  {reached ? 'reached' : 'is at 80% of'} their {alert.limit} limit
                  <span className="text-kumo-subtle"> · {formatUsd(alert.spentUsd)} of {formatUsd(alert.limitUsd)}</span>
                </p>
                <p className="text-xs text-kumo-subtle">
                  {reached ? 'Limit reached' : 'Warning'} · {alert.period} · {formatAgo(new Date(alert.at))}
                </p>
              </div>
            </li>
          )
        })}
      </ul>
      {alerts.length > SHOWN && (
        <p className="border-t border-kumo-line px-5 py-2 text-xs text-kumo-subtle">
          and {alerts.length - SHOWN} older
        </p>
      )}
    </div>
  )
}
