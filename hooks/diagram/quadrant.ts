import type { DiagramResult } from '../contracts'
import { canvas, canvasRows, blockLines, put, unquote } from './canvas'
import { type Row, clip, fail, finish, series, strWidth, summarizeList } from './text'

type Point = { name: string; x: number; y: number }

const axisPair = (rest: string): [string, string] => {
  const [a, b] = rest.split(/\s*-{2,}>\s*/)
  return [unquote(a ?? ''), unquote(b ?? '')]
}

export const drawQuadrant = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^quadrantchart\b/i, 'quadrantChart').slice(1)
  let title = ''
  let xAxis: [string, string] = ['', '']
  let yAxis: [string, string] = ['', '']
  const quads = ['', '', '', '']
  const points: Point[] = []
  for (const raw of lines) {
    const line = raw.trim()
    const kv = /^(title|x-axis|y-axis|quadrant-([1-4]))\s+(.+)$/i.exec(line)
    if (kv) {
      const key = kv[1]!.toLowerCase()
      if (key === 'title') title = unquote(kv[3]!)
      else if (key === 'x-axis') xAxis = axisPair(kv[3]!)
      else if (key === 'y-axis') yAxis = axisPair(kv[3]!)
      else quads[Number(kv[2]) - 1] = unquote(kv[3]!)
      continue
    }
    if (/^(classDef|%%)/i.test(line)) continue
    const m = /^(.+?)\s*(?::::\w+\s*)?:\s*\[\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*\]/.exec(line)
    if (!m) return fail('quadrant', `unrecognized line: ${clip(line, 40)}`)
    const x = Number(m[2])
    const y = Number(m[3])
    if (x < 0 || x > 1 || y < 0 || y > 1) return fail('quadrant', `point out of range 0..1: ${clip(m[1]!, 30)}`)
    points.push({ name: unquote(m[1]!), x, y })
  }
  if (points.length === 0) return fail('quadrant', 'no points')
  if (columns < 26) return fail('quadrant', `too narrow: needs 26 cols, have ${columns}`)
  const W = Math.max(24, Math.min(62, columns - 2))
  const H = columns < 50 ? 12 : 16
  const half = Math.floor(W / 2)
  const cv = canvas(W + 2, H + 2)
  const occ = Array.from({ length: H + 2 }, () => new Array<boolean>(W + 2).fill(false))
  const midRow = 1 + Math.floor(H / 2)
  const midCol = 1 + half
  for (let r = 0; r < H + 2; r++)
    for (let c = 0; c < W + 2; c++) {
      const top = r === 0
      const bottom = r === H + 1
      const left = c === 0
      const right = c === W + 1
      let ch = ''
      if (top || bottom || r === midRow) ch = left ? (top ? '┌' : bottom ? '└' : '├') : right ? (top ? '┐' : bottom ? '┘' : '┤') : c === midCol ? (top ? '┬' : bottom ? '┴' : '┼') : '─'
      else if (left || right || c === midCol) ch = '│'
      if (ch) {
        put(cv, r, c, ch, 'muted')
        occ[r]![c] = true
      }
    }
  const qw = half - 2
  const qlabel = (i: number, row: number, right: boolean) => {
    const text = clip(quads[i]!, qw)
    if (!text) return
    const start = right ? W + 1 - strWidth(text) - 1 : 2
    const at = right ? Math.max(midCol + 2, start) : start
    put(cv, row, at, text, 'muted')
    for (let x = at; x < at + strWidth(text); x++) occ[row]![x] = true
  }
  qlabel(1, 1, false)
  qlabel(0, 1, true)
  qlabel(2, H, false)
  qlabel(3, H, true)
  const pos = points.map(p => ({ col: 1 + Math.round(p.x * (W - 1)), row: 2 + Math.round((1 - p.y) * (H - 3)) }))
  pos.forEach((p, i) => {
    put(cv, p.row, p.col, '●', series(i))
    occ[p.row]![p.col] = true
  })
  const numbered: number[] = []
  points.forEach((pt, i) => {
    const { col, row } = pos[i]!
    const lw = strWidth(pt.name)
    let best: { row: number; start: number; avail: number } | null = null
    for (const dr of [0, 1, -1, 2, -2, 3, -3]) {
      const r = row + dr
      if (r < 2 || r > H - 1) continue
      for (const dir of [1, -1]) {
        let avail = 0
        if (dir === 1) {
          for (let x = col + 2; x <= W && !occ[r]![x]; x++) avail++
        } else {
          for (let x = col - 2; x >= 1 && !occ[r]![x]; x--) avail++
        }
        if (dr !== 0 && occ[r]![col]) continue
        const start = dir === 1 ? col + 2 : col - 1 - Math.min(avail, lw)
        if (avail >= lw) {
          best = { row: r, start, avail }
          break
        }
        if (!best || avail > best.avail) best = { row: r, start, avail }
      }
      if (best && best.avail >= lw) break
    }
    if (best && best.avail >= Math.min(lw, 4)) {
      const text = clip(pt.name, best.avail)
      put(cv, best.row, best.start, text, null)
      for (let x = best.start - 1; x <= best.start + strWidth(text); x++) if (occ[best.row]![x] !== undefined) occ[best.row]![x] = true
    } else {
      numbered.push(i)
      put(cv, row, occ[row]![col + 1] ? col - 1 : col + 1, String(i + 1), 'number')
    }
  })
  const rows: Row[] = []
  const inner = columns
  if (title) rows.push([[clip(title, inner), 'accent']])
  if (yAxis[1]) rows.push([[clip(`↑ ${yAxis[1]}`, inner), 'muted']])
  rows.push(...canvasRows(cv))
  if (yAxis[0]) rows.push([[clip(`↓ ${yAxis[0]}`, inner), 'muted']])
  if (xAxis[0] || xAxis[1]) {
    const width = W + 2
    const left = clip(xAxis[0], Math.floor(width / 2) - 3)
    const right = clip(xAxis[1], Math.floor(width / 2) - 3)
    const gap = Math.max(1, width - strWidth(left) - strWidth(right) - 2)
    rows.push([[left, 'muted'], [` ${'─'.repeat(Math.max(0, gap - 1))}►`, 'muted'], [` ${right}`, 'muted']])
  }
  for (const i of numbered) rows.push([[`${i + 1}`, 'number'], [` ${clip(points[i]!.name, columns - 3)}`, null]])
  const fmt = (n: number) => String(Math.round(n * 100) / 100)
  const alt = `quadrant chart${title ? ` "${title}"` : ''}: x ${xAxis[0] || 'low'} to ${xAxis[1] || 'high'}, y ${yAxis[0] || 'low'} to ${yAxis[1] || 'high'}; ${summarizeList(points.map(p => `${p.name} (${fmt(p.x)}, ${fmt(p.y)})`))}`
  return finish('quadrant', rows, alt, columns)
}
