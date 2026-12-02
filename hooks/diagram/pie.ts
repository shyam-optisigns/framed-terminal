import type { DiagramResult } from '../contracts'
import { bar } from './charts'
import { type Row, bodyLines, clip, fail, finish, padEnd, padStart, series, strWidth, summarizeList } from './text'

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100))

export const drawPie = (source: string, columns: number): DiagramResult => {
  const lines = bodyLines(source, /^pie\b/i)
  if (lines.length === 0) return fail('pie', 'empty pie chart')
  let title = /\btitle\s+(.+)$/i.exec(lines[0]!)?.[1]?.trim() ?? ''
  const slices: { label: string; value: number }[] = []
  for (const line of lines.slice(1)) {
    const t = /^\s*title\s+(.+)$/i.exec(line)
    if (t) title = t[1]!.trim()
    const m = /^\s*"([^"]+)"\s*:\s*(-?\d+(?:\.\d+)?)/.exec(line) ?? /^\s*([^:"]+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line)
    if (m && Number(m[2]) > 0) slices.push({ label: m[1]!.trim(), value: Number(m[2]) })
  }
  if (slices.length === 0) return fail('pie', 'no slices with positive values')
  slices.sort((a, b) => b.value - a.value)
  const total = slices.reduce((n, s) => n + s.value, 0)
  const pcts = slices.map(s => `${((s.value / total) * 100).toFixed(1)}%`)
  const values = slices.map(s => fmt(s.value))
  const pctW = Math.max(...pcts.map(p => p.length))
  const valW = Math.max(...values.map(v => v.length)) + 2
  const labelW = Math.min(Math.max(...slices.map(s => strWidth(s.label))), Math.floor(columns * 0.35))
  const barW = columns - labelW - pctW - valW - 3
  if (barW < 6) return fail('pie', `too narrow: needs ${labelW + pctW + valW + 9} cols, have ${columns}`)
  const max = slices[0]!.value
  const rows: Row[] = []
  if (title) rows.push([[clip(title, columns), 'accent']])
  slices.forEach((s, i) => {
    const b = bar(s.value / max, barW)
    rows.push([
      [padEnd(clip(s.label, labelW), labelW), null],
      [' ', null],
      [b, series(i)],
      [' '.repeat(barW - strWidth(b)), null],
      [' ', null],
      [padStart(pcts[i]!, pctW), null],
      [' ', null],
      [padStart(`(${values[i]!})`, valW), 'muted'],
    ])
  })
  const alt = `pie chart${title ? ` "${title}"` : ''}: ${summarizeList(slices.map((s, i) => `${s.label} ${pcts[i]}`))}`
  return finish('pie', rows, alt, columns)
}
