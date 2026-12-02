import type { DiagramResult } from '../contracts'
import { blockLines, center, canvas, canvasRows, put, unquote } from './canvas'
import { type Row, clip, fail, finish, series, strWidth } from './text'

type Field = { start: number; end: number; label: string }
type Piece = { a: number; b: number; label: string; first: boolean; hue: number }

export const drawPacket = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^packet(-beta)?\b/i, 'packet-beta').slice(1)
  let title = ''
  const fields: Field[] = []
  let next = 0
  for (const raw of lines) {
    const line = raw.trim()
    const t = /^title\s+(.+)$/i.exec(line)
    if (t) {
      title = unquote(t[1]!)
      continue
    }
    if (/^(accTitle|accDescr)\b/i.test(line)) continue
    const range = /^(\d+)(?:\s*-\s*(\d+))?\s*:\s*(.+)$/.exec(line)
    const count = /^\+(\d+)\s*:\s*(.+)$/.exec(line)
    if (range) fields.push({ start: Number(range[1]), end: Number(range[2] ?? range[1]), label: unquote(range[3]!) })
    else if (count && Number(count[1]) > 0) fields.push({ start: next, end: next + Number(count[1]) - 1, label: unquote(count[2]!) })
    else return fail('packet', `unrecognized line: ${clip(line, 40)}`)
    const f = fields[fields.length - 1]!
    if (f.end < f.start) return fail('packet', `bad bit range: ${clip(line, 40)}`)
    next = f.end + 1
  }
  if (fields.length === 0) return fail('packet', 'no fields')
  fields.sort((x, y) => x.start - y.start)
  for (let i = 1; i < fields.length; i++) if (fields[i]!.start <= fields[i - 1]!.end) return fail('packet', `overlapping bit ranges at bit ${fields[i]!.start}`)
  const total = fields[fields.length - 1]!.end + 1
  if (total > 4096) return fail('packet', `too many bits: ${total}`)
  const wide = Math.floor((columns - 1) / 32)
  const bpr = wide >= 2 ? 32 : 16
  const bw = Math.min(4, Math.floor((columns - 1) / bpr))
  if (bw < 2) return fail('packet', `too narrow: needs ${16 * 2 + 1} cols, have ${columns}`)
  const width = bpr * bw
  const all: Field[] = []
  let cursor = 0
  for (const f of fields) {
    if (f.start > cursor) all.push({ start: cursor, end: f.start - 1, label: '' })
    all.push(f)
    cursor = f.end + 1
  }
  if (cursor % bpr !== 0) {
    all.push({ start: cursor, end: Math.ceil(cursor / bpr) * bpr - 1, label: '' })
    cursor = Math.ceil(cursor / bpr) * bpr
  }
  const nRows = cursor / bpr
  const pieces: Piece[][] = Array.from({ length: nRows }, () => [])
  all.forEach((f, hue) => {
    for (let r = Math.floor(f.start / bpr); r <= Math.floor(f.end / bpr); r++) {
      const a = Math.max(f.start, r * bpr) - r * bpr
      const b = Math.min(f.end, r * bpr + bpr - 1) - r * bpr
      pieces[r]!.push({ a, b, label: f.label, first: r === Math.floor(f.start / bpr), hue })
    }
  })
  const rows: Row[] = []
  if (title) rows.push([[clip(title, columns), 'accent']])
  const ruler = canvas(width + 1, 1)
  for (const k of bpr === 32 ? [0, 8, 16, 24] : [0, 8]) put(ruler, 0, k * bw, String(k), 'muted')
  const last = String(bpr - 1)
  put(ruler, 0, width - strWidth(last) + 1, last, 'muted')
  rows.push(canvasRows(ruler)[0]!)
  const stops = (r: number): Set<number> => {
    const s = new Set<number>()
    if (r < 0 || r >= nRows) return s
    for (const p of pieces[r]!) {
      s.add(p.a * bw)
      s.add((p.b + 1) * bw)
    }
    return s
  }
  const border = (r: number): Row => {
    const above = stops(r - 1)
    const below = stops(r)
    let out = ''
    for (let x = 0; x <= width; x++) {
      const up = above.has(x)
      const down = below.has(x)
      if (x === 0) out += up && down ? '├' : up ? '└' : '┌'
      else if (x === width) out += up && down ? '┤' : up ? '┘' : '┐'
      else out += up && down ? '┼' : up ? '┴' : down ? '┬' : '─'
    }
    return [[out, 'muted']]
  }
  for (let r = 0; r < nRows; r++) {
    rows.push(border(r))
    const row: Row = []
    for (const p of pieces[r]!) {
      const cw = (p.b - p.a + 1) * bw - 1
      const text = p.label ? (p.first ? p.label : `↳ ${p.label}`) : ''
      row.push(['│', 'muted'], [center(clip(text, cw), cw), p.first && p.label ? series(p.hue) : 'muted'])
    }
    row.push(['│', 'muted'])
    rows.push(row)
  }
  rows.push(border(nRows))
  const alt = `packet diagram${title ? ` "${title}"` : ''}: ${total} bits: ${fields.map(f => `${f.label} (bits ${f.start}${f.end > f.start ? `-${f.end}` : ''})`).join(', ')}`.slice(0, 400)
  return finish('packet', rows, alt, columns)
}
