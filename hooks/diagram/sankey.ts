import type { DiagramResult } from '../contracts'
import { bar } from './charts'
import { blockLines, fmtNum } from './canvas'
import { type Row, clip, fail, finish, padEnd, padStart, series, strWidth, summarizeList } from './text'

const csv = (line: string): string[] => {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  out.push(cur.trim())
  return out
}

export const drawSankey = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^sankey(-beta)?\b/i, 'sankey-beta').slice(1)
  const flows: { from: string; to: string; value: number }[] = []
  for (const raw of lines) {
    if (!raw.trim()) continue
    const f = csv(raw.trim())
    const value = Number(f[2])
    if (f.length !== 3 || !f[0] || !f[1] || !Number.isFinite(value) || f[2] === '') {
      if (flows.length === 0 && /^source$/i.test(f[0] ?? '')) continue
      return fail('sankey', `expected source,target,value: ${clip(raw.trim(), 40)}`)
    }
    if (value <= 0) return fail('sankey', `value must be positive: ${clip(raw.trim(), 40)}`)
    flows.push({ from: f[0], to: f[1], value })
  }
  if (flows.length === 0) return fail('sankey', 'no flows')
  const nodes = [...new Set(flows.flatMap(f => [f.from, f.to]))]
  const hue = new Map(nodes.map((n, i) => [n, i]))
  const sorted = [...flows].sort((a, b) => b.value - a.value)
  const values = sorted.map(f => fmtNum(f.value))
  const valW = Math.max(...values.map(v => v.length))
  const want = Math.max(...sorted.map(f => strWidth(f.from) + strWidth(f.to) + 3))
  const labelW = Math.min(want, Math.floor(columns * 0.55))
  const barW = columns - labelW - valW - 2
  if (labelW < 11 || barW < 4) return fail('sankey', `too narrow: needs ${11 + valW + 6} cols, have ${columns}`)
  const max = sorted[0]!.value
  const avail = labelW - 3
  const rows: Row[] = sorted.map((f, i) => {
    const sw = strWidth(f.from)
    const tw = strWidth(f.to)
    const half = Math.floor(avail / 2)
    const sb = sw + tw <= avail ? sw : sw <= half ? sw : tw <= half ? avail - tw : half
    const from = clip(f.from, sb)
    const to = clip(f.to, avail - sb)
    const b = bar(f.value / max, barW)
    return [
      [from, series(hue.get(f.from)!)],
      [' → ', 'muted'],
      [padEnd(to, labelW - 3 - strWidth(from)), null],
      [' ', null],
      [padEnd(b, barW), series(hue.get(f.to)!)],
      [' ', null],
      [padStart(values[i]!, valW), 'number'],
    ]
  })
  const alt = `sankey diagram: ${nodes.length} nodes, ${flows.length} flows: ${summarizeList(sorted.map((f, i) => `${f.from} to ${f.to} ${values[i]}`))}`
  return finish('sankey', rows, alt, columns)
}
