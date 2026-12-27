import { useCallback, useEffect, useRef, useState } from 'react'
import type { RpcStub } from 'capnweb'
import { Loader } from '@cloudflare/kumo'
import { ArrowClockwise, X } from '@phosphor-icons/react'
import { USAGE_RANGES, type AdminApi, type UsageRange, type UsageReport } from '@gadgets/workshop-shared/api'
import { WorkshopButton } from '../../components/WorkshopControls'
import { formatCount, formatPercent, formatUsd, userLabel } from './format'
import { useDarkMode } from './useAdminApi'
import { UsageChart, type UsageMetric } from './UsageChart'
import { ModelUsageTable, UserUsageTable } from './UsageTables'

const RANGE_LABELS: Record<UsageRange, string> = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' }

// A segmented control: one row of buttons, the chosen one filled.
function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-kumo-line bg-kumo-elevated p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${value === option.value ? 'bg-kumo-brand text-white' : 'text-kumo-subtle hover:text-kumo-default'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="bg-kumo-elevated border border-kumo-line rounded-xl px-4 py-3">
      <p className="text-xs text-kumo-subtle">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-kumo-default">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-kumo-subtle">{detail}</p>}
    </div>
  )
}

/** The Reporting tab: usage from the deployment's AI Gateway, by time, user and model. */
export function ReportingPanel({ admin }: { admin: RpcStub<AdminApi> }) {
  const dark = useDarkMode()
  const [range, setRange] = useState<UsageRange>('7d')
  const [metric, setMetric] = useState<UsageMetric>('cost')
  const [focus, setFocus] = useState<string | null>(null)
  const [report, setReport] = useState<UsageReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Only the latest request may update the panel, so a slow 30d answer can't land on the 24h view.
  const latestRequest = useRef(0)
  const load = useCallback(async (next: UsageRange) => {
    const request = ++latestRequest.current
    setLoading(true)
    try {
      const result = await admin.getUsageReport(next)
      if (request !== latestRequest.current) return
      setReport(result)
      setError(null)
    } catch (err) {
      if (request !== latestRequest.current) return
      console.error('Failed to load the usage report:', err)
      setError(err instanceof Error ? err.message : 'Failed to load usage.')
    } finally {
      if (request === latestRequest.current) setLoading(false)
    }
  }, [admin])

  useEffect(() => { void load(range) }, [load, range])

  const totals = report?.totals
  const activeUsers = report?.byUser.filter((u) => u.key !== '').length ?? 0
  const focused = focus !== null ? report?.byUser.find((u) => u.key === focus) : undefined

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Time range"
            value={range}
            onChange={(next) => { setRange(next) }}
            options={USAGE_RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))}
          />
          <Segmented
            label="Chart metric"
            value={metric}
            onChange={setMetric}
            options={[{ value: 'cost', label: 'Spend' }, { value: 'requests', label: 'Requests' }]}
          />
        </div>
        <div className="flex items-center gap-2">
          {focus !== null && (
            <WorkshopButton className="!h-8" onClick={() => setFocus(null)}>
              <X size={14} /> {userLabel(focus)}
            </WorkshopButton>
          )}
          <WorkshopButton className="!h-8" onClick={() => void load(range)} disabled={loading} aria-label="Refresh">
            <ArrowClockwise size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </WorkshopButton>
        </div>
      </div>

      {error && <p className="text-sm text-kumo-danger">{error}</p>}

      {!report && loading && <div className="flex justify-center py-16"><Loader size="lg" /></div>}

      {report && totals && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Tile
              label={focused ? `Spend · ${userLabel(focused.key)}` : 'Spend'}
              value={formatUsd(focused?.costUsd ?? totals.costUsd)}
              detail={focused ? `${formatPercent(focused.costUsd, totals.costUsd)} of ${formatUsd(totals.costUsd)}` : RANGE_LABELS[range]}
            />
            <Tile label="Requests" value={formatCount(focused?.requests ?? totals.requests)} />
            <Tile
              label="Tokens in / out"
              value={`${formatCount(focused?.tokensIn ?? totals.tokensIn)} / ${formatCount(focused?.tokensOut ?? totals.tokensOut)}`}
            />
            <Tile
              label="Error rate"
              value={formatPercent(focused?.erroredRequests ?? totals.erroredRequests, focused?.requests ?? totals.requests)}
              detail={`${formatCount(focused?.erroredRequests ?? totals.erroredRequests)} failed`}
            />
            <Tile label="Active users" value={String(activeUsers)} detail={`${formatPercent(totals.cachedRequests, totals.requests)} served from cache`} />
          </div>

          <div className="bg-kumo-elevated border border-kumo-line rounded-xl p-4">
            {report.series.length === 0
              ? <p className="py-16 text-center text-sm text-kumo-subtle">No requests in this range.</p>
              : <UsageChart report={report} metric={metric} dark={dark} focus={focus} onFocus={setFocus} />}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <UserUsageTable report={report} dark={dark} focus={focus} onFocus={setFocus} />
            <ModelUsageTable report={report} focus={focus} />
          </div>

          <p className="text-xs text-kumo-subtle">
            From AI Gateway analytics for this deployment’s gateway. Cost is AI Gateway’s estimate
            from token counts, and the newest requests can take a minute or two to appear.
            {report.bucket === 'day' && ' Daily bars are UTC days.'}
          </p>
        </>
      )}
    </div>
  )
}
