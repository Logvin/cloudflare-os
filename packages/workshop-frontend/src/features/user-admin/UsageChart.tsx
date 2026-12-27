import { useMemo } from 'react'
import { Chart } from '@cloudflare/kumo'
import * as echartsCore from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { UsageReport } from '@gadgets/workshop-shared/api'
import { formatCount, formatUsd, userLabel } from './format'
import { OTHERS, colorsFor, seriesOf } from './seriesColors'

echartsCore.use([BarChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])
// Kumo types its prop as the full echarts namespace; the core build with the parts registered
// above is what it calls at runtime, and keeps the rest of echarts out of the bundle.
const echarts = echartsCore as unknown as typeof import('echarts')

export type UsageMetric = 'cost' | 'requests'

type Props = {
  report: UsageReport
  metric: UsageMetric
  dark: boolean
  /** The user the dashboard is focused on, or null for everyone. */
  focus: string | null
  onFocus: (user: string | null) => void
}

// Text and grid inks from the theme, so the chart sits in Desert Dusk rather than on top of it.
function inks(dark: boolean) {
  return dark
    ? { text: '#b8a9c4', grid: '#2d2338', surface: '#221a2b' }
    : { text: '#7a6a58', grid: '#ece2cd', surface: '#f6f0e4' }
}

function tickLabel(at: number, bucket: UsageReport['bucket']): string {
  return bucket === 'day'
    ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    : new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', month: 'short', day: 'numeric' })
}

/** Spend or requests over time, stacked by user. Clicking a user's bars focuses the dashboard on them. */
export function UsageChart({ report, metric, dark, focus, onFocus }: Props) {
  const options = useMemo(() => {
    const users = report.byUser.map((u) => u.key)
    const colors = colorsFor(users, dark)
    const ink = inks(dark)
    const step = report.bucket === 'day' ? 86_400_000 : 3_600_000
    const first = Math.floor(report.start.getTime() / step) * step
    const buckets: number[] = []
    for (let at = first; at <= report.end.getTime(); at += step) buckets.push(at)

    // value[series][bucket index]
    const bySeries = new Map<string, number[]>()
    for (const point of report.series) {
      const series = seriesOf(point.user, users)
      const row = bySeries.get(series) ?? Array.from({ length: buckets.length }, () => 0)
      const index = Math.round((point.at - first) / step)
      if (index >= 0 && index < buckets.length) {
        row[index] += metric === 'cost' ? point.costUsd : point.requests
      }
      bySeries.set(series, row)
    }
    // Named users in name order, "Others" last, so stacking and colors never follow rank.
    const order = [...bySeries.keys()].toSorted((a, b) =>
      a === OTHERS ? 1 : b === OTHERS ? -1 : a.localeCompare(b))
    const format = metric === 'cost' ? formatUsd : formatCount

    return {
      animationDuration: 300,
      grid: { left: 8, right: 8, top: 40, bottom: 8, containLabel: true },
      legend: {
        top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10,
        textStyle: { color: ink.text }, formatter: (name: string) => userLabel(name),
      },
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        valueFormatter: (value: number) => format(value),
      },
      xAxis: {
        type: 'category', data: buckets.map((at) => tickLabel(at, report.bucket)),
        axisLine: { lineStyle: { color: ink.grid } }, axisTick: { show: false },
        axisLabel: { color: ink.text, hideOverlap: true },
      },
      yAxis: {
        type: 'value', splitLine: { lineStyle: { color: ink.grid } },
        axisLabel: { color: ink.text, formatter: (value: number) => format(value) },
      },
      series: order.map((name) => ({
        name,
        type: 'bar',
        stack: 'usage',
        barMaxWidth: 28,
        data: bySeries.get(name),
        itemStyle: {
          color: colors.get(name),
          // A surface gap between stacked segments and neighbouring bars.
          borderColor: ink.surface, borderWidth: 1,
          opacity: focus === null || focus === name ? 1 : 0.25,
        },
        emphasis: { focus: 'series' },
      })),
    }
  }, [report, metric, dark, focus])

  return (
    <Chart
      echarts={echarts}
      options={options as never}
      height={300}
      isDarkMode={dark}
      onEvents={{
        click: (params: { seriesName?: string }) => {
          const name = params.seriesName
          if (!name || name === OTHERS) return
          onFocus(focus === name ? null : name)
        },
      }}
    />
  )
}
