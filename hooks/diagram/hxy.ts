import type { DiagramResult } from '../contracts'
import { bar } from './charts'
import { blockLines, fmtNum, unquote } from './canvas'
import { type Row, clip, fail, finish, padEnd, padStart, rowWidth, series, strWidth, summarizeList } from './text'
import { categoryLabels } from './xychart'

export const isHorizontalXY = (source: string): boolean => /^\s*xychart(-beta)?\s+horizontal\b/im.test(source)

export const drawHorizontalXY = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^xychart(-beta)?\b/i, 'xychart-beta')
  let title = ''
  let range: [number, number] | null = null
  const sets: { name: string; kind: string; values: number[] }[] = []
  for (const raw of lines.slice(1)) {
    const line = raw.trim()
    const t = /^title\s+(.+)$/i.exec(line)
    const y = /^y-axis\b(.*)$/i.exec(line)
    const s = /^(bar|line)\s*(?:("[^"]*"|'[^']*')\s*)?\[([^\]]*)\]/i.exec(line)
    if (t) title = unquote(t[1]!)
    else if (y) {
      const r = /(-?\d*\.?\d+)\s*-->\s*(-?\d*\.?\d+)/.exec(y[1]!)
      if (r) range = [Number(r[1]), Number(r[2])]
    } else if (s) {
      const values = s[3]!.split(',').map(v => Number(v.trim()))
      if (values.some(v => !Number.isFinite(v))) return fail('xychart', `non-numeric value in: ${clip(line, 40)}`)
      sets.push({ name: s[2] ? unquote(s[2]) : s[1]!.toLowerCase(), kind: s[1]!.toLowerCase(), values })
    }
  }
  if (sets.length === 0) return fail('xychart', 'no bar or line series')
  const n = Math.max(...sets.map(x => x.values.length))
  const cats = categoryLabels(source)
  const label = (i: number) => cats[i] ?? String(i + 1)
  const all = sets.flatMap(x => x.values)
  const lo = range ? range[0] : Math.min(0, ...all)
  const hi = range ? range[1] : Math.max(...all)
  const span = hi - lo || 1
  const labelW = Math.min(Math.max(...Array.from({ length: n }, (_, i) => strWidth(label(i)))), Math.floor(columns * 0.3))
  const valW = Math.max(...all.map(v => fmtNum(v).length))
  const barW = columns - labelW - valW - 2
  if (barW < 6) return fail('xychart', `too narrow: needs ${labelW + valW + 8} cols, have ${columns}`)
  const rows: Row[] = []
  if (title) rows.push([[clip(title, columns), 'accent']])
  if (sets.length > 1) {
    const legend: Row = []
    sets.forEach((x, i) => legend.push([x.kind === 'line' ? '● ' : '■ ', series(i)], [`${x.name}   `, null]))
    rows.push(rowWidth(legend) <= columns ? legend : [[clip(sets.map(x => x.name).join(', '), columns), 'muted']])
  }
  for (let i = 0; i < n; i++) {
    sets.forEach((x, k) => {
      const v = x.values[i]
      if (v === undefined) return
      const b = x.kind === 'line' ? `${'·'.repeat(Math.max(0, Math.round(((v - lo) / span) * (barW - 1))))}●` : bar((v - lo) / span, barW)
      rows.push([
        [padEnd(k === 0 ? clip(label(i), labelW) : '', labelW), null],
        [' ', null],
        [padEnd(b, barW), series(k)],
        [' ', null],
        [padStart(fmtNum(v), valW), 'number'],
      ])
    })
  }
  const alt = `horizontal chart${title ? ` "${title}"` : ''}: ${summarizeList(sets.map(x => `${x.name}: ${x.values.map((v, i) => `${label(i)} ${fmtNum(v)}`).join(', ')}`))}`
  return finish('xychart', rows, alt, columns)
}
