import type { Rgb } from '../contracts'
import { type Row, bodyLines, cellWidth, clip, strWidth } from './text'

export type Canvas = { w: number; h: number; t: string[][]; c: (Rgb | null)[][] }

export const canvas = (w: number, h: number): Canvas => ({
  w,
  h,
  t: Array.from({ length: h }, () => new Array<string>(w).fill(' ')),
  c: Array.from({ length: h }, () => new Array<Rgb | null>(w).fill(null)),
})

export const put = (cv: Canvas, r: number, col: number, text: string, color: Rgb | null): number => {
  if (r < 0 || r >= cv.h) return 0
  let x = col
  for (const ch of text) {
    const wd = cellWidth(ch.codePointAt(0)!)
    if (wd === 0) continue
    if (x < 0 || x + wd > cv.w) break
    cv.t[r]![x] = ch
    cv.c[r]![x] = color
    if (wd === 2) {
      cv.t[r]![x + 1] = ''
      cv.c[r]![x + 1] = color
    }
    x += wd
  }
  return x - col
}

export const canvasRows = (cv: Canvas): Row[] => cv.t.map((row, r) => row.map((t, x) => [t, cv.c[r]![x] ?? null] as const))

export const center = (text: string, width: number): string => {
  const w = strWidth(text)
  const left = Math.max(0, Math.floor((width - w) / 2))
  return ' '.repeat(left) + text + ' '.repeat(Math.max(0, width - w - left))
}

export const wrap = (text: string, width: number): string[] => {
  if (width < 1) return []
  const out: string[] = []
  let line = ''
  let lw = 0
  const push = () => {
    if (line) out.push(line)
    line = ''
    lw = 0
  }
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const ww = strWidth(word)
    if (ww > width) {
      if (lw) push()
      let piece = ''
      let pw = 0
      for (const ch of word) {
        const cw = cellWidth(ch.codePointAt(0)!)
        if (pw + cw > width) {
          out.push(piece)
          piece = ''
          pw = 0
        }
        piece += ch
        pw += cw
      }
      line = piece
      lw = pw
      continue
    }
    if (lw && lw + 1 + ww > width) push()
    line += (lw ? ' ' : '') + word
    lw += (lw ? 1 : 0) + ww
  }
  push()
  return out
}

export const blockLines = (source: string, header: RegExp, name: string): string[] => {
  const found = bodyLines(source, header)
  if (found.length > 0) return found
  const rest = bodyLines(`${name}\n${source}`, header)
  return rest
}

export const unquote = (s: string): string => s.trim().replace(/^(["'`])(.*)\1$/s, '$2').trim()

export const fmtNum = (n: number): string => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100))

export const clipTo = (s: string, w: number): string => clip(s, Math.max(0, w))
