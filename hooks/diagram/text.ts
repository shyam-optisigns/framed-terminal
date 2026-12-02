import type { DiagramResult, Rgb } from '../contracts'

export type Seg = readonly [string, Rgb | null]
export type Row = Seg[]

export const cellWidth = (cp: number): number => {
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0
  if (cp < 0x300) return 1
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0
  const wide =
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  return wide ? 2 : 1
}

export const strWidth = (s: string): number => {
  let total = 0
  for (const ch of s) total += cellWidth(ch.codePointAt(0)!)
  return total
}

export const clip = (s: string, max: number): string => {
  if (strWidth(s) <= max) return s
  let out = ''
  let used = 0
  for (const ch of s) {
    const w = cellWidth(ch.codePointAt(0)!)
    if (used + w > max - 1) break
    out += ch
    used += w
  }
  return max > 0 ? `${out.trimEnd()}…` : ''
}

export const padEnd = (s: string, width: number): string => s + ' '.repeat(Math.max(0, width - strWidth(s)))

export const padStart = (s: string, width: number): string => ' '.repeat(Math.max(0, width - strWidth(s))) + s

export const maxWidth = (lines: readonly string[]): number => lines.reduce((m, l) => Math.max(m, strWidth(l)), 0)

export const series = (i: number): Rgb => `series:${((i % 8) + 8) % 8}`

export const rowWidth = (row: Row): number => row.reduce((n, [t]) => n + strWidth(t), 0)

export const finish = (kind: string, rows: Row[], alt: string, columns: number): DiagramResult => {
  const lines = rows.map(row => row.map(seg => seg[0]).join('').trimEnd())
  const colors = rows.map((row, i) => {
    const flat = row.flatMap(([t, c]) => Array.from(t, () => c))
    return flat.slice(0, Array.from(lines[i]!).length)
  })
  const need = maxWidth(lines)
  if (need > columns) return { ok: false, kind, reason: `too wide: needs ${need} cols, have ${columns}` }
  return { ok: true, kind, lines, colors, alt }
}

export const fail = (kind: string, reason: string): DiagramResult => ({ ok: false, kind, reason })

export const bodyLines = (source: string, header: RegExp): string[] => {
  const lines = source.replace(/\r/g, '').replace(/^\s*---[\s\S]*?\n---\s*\n/, '').split('\n')
  const out: string[] = []
  let seen = false
  for (const raw of lines) {
    const line = raw.replace(/%%.*$/, '')
    if (!line.trim()) continue
    if (!seen) {
      if (header.test(line.trim())) {
        seen = true
        out.push(line.trim())
      }
      continue
    }
    out.push(line)
  }
  return out
}

export const summarizeList = (items: string[], limit = 160): string => {
  let out = ''
  for (const item of items) {
    const next = out ? `${out}, ${item}` : item
    if (next.length > limit) return `${out}, …`
    out = next
  }
  return out
}
