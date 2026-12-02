import type { DiagramResult } from '../contracts'
import { bar, brailleLine, sparkline } from './charts'
import { type Row, clip, fail, finish, padEnd, padStart, series, strWidth } from './text'

export type Spec = { type?: string; title?: string; data?: unknown; series?: unknown }

export const nums = (text: string): number[] => (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)

export const parse = (source: string): Spec => {
  const text = source.trim()
  if (text.startsWith('{') || text.startsWith('[')) {
    const value: unknown = JSON.parse(text)
    return Array.isArray(value) ? { data: value } : (value as Spec)
  }
  const rows = text.split('\n').map(l => l.split(/[,\t]/).map(s => s.trim())).filter(r => r.length && r[0])
  const labeled = rows.filter(r => r.length >= 2 && Number.isFinite(Number(r[r.length - 1])))
  if (labeled.length >= rows.length - 1 && labeled.length > 0) return { type: 'bar', data: labeled.map(r => ({ label: r.slice(0, -1).join(' '), value: Number(r[r.length - 1]) })) }
  return { type: 'line', data: nums(text) }
}

export const items = (data: unknown): { label: string; value: number }[] =>
  (Array.isArray(data) ? data : []).flatMap((d: unknown, i) =>
    typeof d === 'number' ? [{ label: String(i + 1), value: d }] : d && typeof d === 'object' && Number.isFinite(Number((d as { value?: unknown }).value)) ? [{ label: String((d as { label?: unknown }).label ?? i + 1), value: Number((d as { value: unknown }).value) }] : [],
  )

export const drawQuick = (lang: string, source: string, columns: number): DiagramResult => {
  const kind = lang === 'sparkline' ? 'sparkline' : 'chart'
  let spec: Spec
  try {
    spec = lang === 'sparkline' ? { type: 'sparkline', data: nums(source) } : parse(source)
  } catch {
    return fail(kind, 'invalid chart data: expected JSON, "label,value" lines, or numbers')
  }
  const type = spec.type ?? 'bar'
  const rows: Row[] = []
  if (spec.title) rows.push([[clip(spec.title, columns), 'accent']])
  const list = items(spec.data)
  if (list.length === 0 && !spec.series) return fail(kind, 'no numeric data')
  if (type === 'sparkline') {
    const values = list.map(i => i.value)
    rows.push([[clip(sparkline(values), columns), series(0)], [`  ${Math.min(...values)}..${Math.max(...values)}`, 'muted']])
    return finish(kind, rows, `sparkline of ${values.length} values from ${Math.min(...values)} to ${Math.max(...values)}`, columns)
  }
  if (type === 'line') {
    const all = Array.isArray(spec.series) ? (spec.series as number[][]) : [list.map(i => i.value)]
    const width = Math.max(10, columns - 8)
    const lo = Math.min(...all.flat())
    const hi = Math.max(...all.flat())
    brailleLine(all, width, 6).forEach((line, r, arr) => {
      const axis = r === 0 ? String(hi) : r === arr.length - 1 ? String(lo) : ''
      rows.push([[padStart(axis, 6), 'muted'], [' ', null], [line, series(0)]])
    })
    return finish(kind, rows, `line chart with ${all.length} series, values from ${lo} to ${hi}`, columns)
  }
  const labelW = Math.min(Math.max(...list.map(i => strWidth(i.label))), Math.floor(columns / 3))
  const valW = Math.max(...list.map(i => String(i.value).length))
  const barW = columns - labelW - valW - 2
  if (barW < 4) return fail(kind, `too narrow: needs ${labelW + valW + 6} cols, have ${columns}`)
  const max = Math.max(...list.map(i => i.value)) || 1
  list.forEach((item, i) => {
    const b = bar(item.value / max, barW)
    rows.push([[padEnd(clip(item.label, labelW), labelW), null], [' ', null], [b, series(i)], [' '.repeat(barW - strWidth(b) + 1), null], [padStart(String(item.value), valW), 'muted']])
  })
  return finish(kind, rows, `bar chart: ${list.map(i => `${i.label} ${i.value}`).join(', ').slice(0, 160)}`, columns)
}
