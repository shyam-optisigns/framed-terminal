import type { Rgb } from '../contracts'
import { series } from './text'

const LINE = /[─-╿◇▷●]/
const ARROW = /[►◄▲▼]/

type Rect = { r: number; c: number; r2: number; c2: number }

export const paint = (lines: readonly string[]): (Rgb | null)[][] => {
  const grid = lines.map(l => Array.from(l))
  const at = (r: number, c: number) => grid[r]?.[c] ?? ' '
  const colors = grid.map(row => row.map((): Rgb | null => null))
  const rects: Rect[] = []
  grid.forEach((row, r) =>
    row.forEach((ch, c) => {
      if (!/[┌╭(]/.test(ch)) return
      let c2 = c + 1
      while (/[─┬┴┼▲▼]/.test(at(r, c2))) c2++
      if (c2 === c + 1 || !/[┐╮)]/.test(at(r, c2))) return
      let r2 = r + 1
      while (/[│├┤┼►◄]/.test(at(r2, c))) r2++
      if (/[└╰(]/.test(at(r2, c)) && /[┘╯)]/.test(at(r2, c2))) rects.push({ r, c, r2, c2 })
    }),
  )
  const inside = (a: Rect, b: Rect) => a !== b && b.r > a.r && b.r2 < a.r2 && b.c > a.c && b.c2 < a.c2
  const hues = new Map<string, number>()
  for (const { r, c, r2, c2 } of rects.filter(a => !rects.some(b => inside(a, b)))) {
    const rowsInside: string[] = []
    for (let y = r + 1; y < r2; y++) rowsInside.push((grid[y] ?? []).slice(c + 1, c2).join(''))
    const label = rowsInside.join(' ').trim()
    if (!hues.has(label)) hues.set(label, hues.size)
    for (let y = r; y <= r2; y++) for (let x = c; x <= c2; x++) if (at(y, x).trim()) colors[y]![x] = series(hues.get(label)!)
  }
  const starts = [...new Set(grid.flatMap(row => row.flatMap((ch, c) => (ch === '█' && row[c - 1] !== '█' ? [c] : []))))].sort((a, b) => a - b)
  const ticks = [...grid].reverse().find(row => row.includes('┬'))?.filter(ch => ch === '┬').length ?? 0
  const tops = starts.map(x => grid.findIndex(row => row[x] === '█'))
  const single = starts.length > 1 && starts.length <= ticks
  const barColor = (i: number): Rgb => (single ? (tops[i] === Math.min(...tops) ? 'accent' : series(0)) : series(i))
  grid.forEach((row, r) => {
    const axis = /^(\s*)(-?[\d.,]+[kMG%]?)\s*[┤┼]/.exec(row.join(''))
    if (axis) {
      const from = Array.from(axis[1]!).length
      const len = Array.from(axis[2]!).length
      for (let x = from; x < from + len; x++) colors[r]![x] = 'number'
    }
    row.forEach((ch, c) => {
      if (colors[r]![c] !== null) return
      if (ch === '█') {
        let s = c
        while (row[s - 1] === '█') s--
        colors[r]![c] = barColor(starts.indexOf(s))
      } else if (ch === '·' || LINE.test(ch)) colors[r]![c] = 'muted'
      else if (ARROW.test(ch)) colors[r]![c] = 'accent'
    })
  })
  return colors
}
