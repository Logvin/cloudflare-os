import type { UsageBreakdown, UsageReport } from '@gadgets/workshop-shared/api'
import { formatCount, formatPercent, formatUsd, shortModelName, userLabel } from './format'
import { colorsFor } from './seriesColors'

// A thin share bar under a value: the row's share of the column's total.
function ShareBar({ share, color }: { share: number; color: string }) {
  return (
    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-kumo-tint" aria-hidden>
      <div className="h-full rounded-full" style={{ width: `${Math.max(share * 100, share > 0 ? 2 : 0)}%`, background: color }} />
    </div>
  )
}

type UserProps = {
  report: UsageReport
  dark: boolean
  focus: string | null
  onFocus: (user: string | null) => void
}

/** Usage by user: click a row to focus the dashboard on that user, again to clear it. */
export function UserUsageTable({ report, dark, focus, onFocus }: UserProps) {
  const colors = colorsFor(report.byUser.map((u) => u.key), dark)
  const total = report.totals.costUsd
  return (
    <div className="overflow-x-auto bg-kumo-elevated border border-kumo-line rounded-xl">
      <table className="w-full text-left text-sm">
        <caption className="px-4 pt-3 text-left text-sm font-medium text-kumo-default">By user</caption>
        <thead>
          <tr className="border-b border-kumo-line text-xs text-kumo-subtle">
            <th className="px-4 py-2 font-medium">User</th>
            <th className="px-4 py-2 font-medium text-right">Spend</th>
            <th className="px-4 py-2 font-medium text-right">Requests</th>
            <th className="px-4 py-2 font-medium text-right">Tokens in / out</th>
            <th className="px-4 py-2 font-medium text-right">Errors</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-kumo-line">
          {report.byUser.map((row) => {
            const selected = focus === row.key
            return (
              <tr
                key={row.key || '(untagged)'}
                className={`cursor-pointer transition-colors hover:bg-kumo-tint ${selected ? 'bg-kumo-tint' : ''} ${focus !== null && !selected ? 'opacity-60' : ''}`}
                onClick={() => onFocus(selected ? null : row.key)}
                aria-selected={selected}
              >
                <td className="px-4 py-2.5">
                  <span className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ background: colors.get(row.key) }} aria-hidden />
                    <span className="truncate text-kumo-default">{userLabel(row.key)}</span>
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-kumo-default">
                  {formatUsd(row.costUsd)}
                  <span className="ml-1 text-xs text-kumo-subtle">{formatPercent(row.costUsd, total)}</span>
                  <ShareBar share={total ? row.costUsd / total : 0} color={colors.get(row.key) ?? ''} />
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-kumo-default">{formatCount(row.requests)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-kumo-subtle">
                  {formatCount(row.tokensIn)} / {formatCount(row.tokensOut)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-kumo-subtle">{formatCount(row.erroredRequests)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {report.byUser.some((u) => u.key === '') && (
        <p className="px-4 pb-3 pt-1 text-xs text-kumo-subtle">
          Untagged requests carried no user, such as an admin testing a model.
        </p>
      )}
    </div>
  )
}

type ModelProps = { report: UsageReport; focus: string | null }

// The model rows to show: everyone's, or the focused user's from the user/model matrix.
function modelRows(report: UsageReport, focus: string | null): UsageBreakdown[] {
  if (focus === null) return report.byModel
  return report.byUserModel
    .filter((row) => row.user === focus)
    .map((row) => {
      const all = report.byModel.find((m) => m.key === row.model)
      return {
        key: row.model, provider: all?.provider, requests: row.requests, costUsd: row.costUsd,
        tokensIn: 0, tokensOut: 0, cachedRequests: 0, erroredRequests: 0,
      }
    })
    .toSorted((a, b) => b.costUsd - a.costUsd)
}

/** Usage by model, for everyone or for the focused user. */
export function ModelUsageTable({ report, focus }: ModelProps) {
  const rows = modelRows(report, focus)
  const total = rows.reduce((sum, row) => sum + row.costUsd, 0)
  return (
    <div className="overflow-x-auto bg-kumo-elevated border border-kumo-line rounded-xl">
      <table className="w-full text-left text-sm">
        <caption className="px-4 pt-3 text-left text-sm font-medium text-kumo-default">
          By model{focus !== null && <span className="font-normal text-kumo-subtle"> · {userLabel(focus)}</span>}
        </caption>
        <thead>
          <tr className="border-b border-kumo-line text-xs text-kumo-subtle">
            <th className="px-4 py-2 font-medium">Model</th>
            <th className="px-4 py-2 font-medium text-right">Spend</th>
            <th className="px-4 py-2 font-medium text-right">Requests</th>
            <th className="px-4 py-2 font-medium text-right">Avg / request</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-kumo-line">
          {rows.map((row) => (
            <tr key={`${row.provider ?? ''}:${row.key}`}>
              <td className="px-4 py-2.5">
                <p className="truncate text-kumo-default" title={row.key}>{shortModelName(row.key)}</p>
                <p className="truncate text-xs text-kumo-subtle">{row.provider}</p>
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-kumo-default">
                {formatUsd(row.costUsd)}
                <ShareBar share={total ? row.costUsd / total : 0} color="var(--color-kumo-brand)" />
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-kumo-default">{formatCount(row.requests)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-kumo-subtle">
                {row.requests ? formatUsd(row.costUsd / row.requests) : '—'}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={4} className="px-4 py-6 text-center text-xs text-kumo-subtle">No requests in this range.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
