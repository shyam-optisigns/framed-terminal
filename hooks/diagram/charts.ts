import { clip, padEnd, padStart, strWidth } from './text'

const BLOCKS = '▁▂▃▄▅▆▇█'
const EIGHTHS = ' ▏▎▍▌▋▊▉'
const BRAILLE_BITS = [
  [0x01, 0x02, 0x04, 0x40],
  [0x08, 0x10, 0x20, 0x80],
] as const

const finite = (values: readonly number[]): number[] => values.filter(Number.isFinite)

export const sparkline = (values: readonly number[]): string => {
  const nums = finite(values)
  if (nums.length === 0) return ''
  const lo = Math.min(...nums)
  const hi = Math.max(...nums)
  return nums.map(v => BLOCKS[hi === lo ? 3 : Math.round(((v - lo) / (hi - lo)) * 7)]!).join('')
}

export const bar = (ratio: number, width: number): string => {
  const eighths = Math.round(Math.max(0, Math.min(1, ratio)) * width * 8)
  const full = Math.floor(eighths / 8)
  const part = eighths % 8
  return '█'.repeat(full) + (part ? EIGHTHS[part]! : '')
}

export const brailleLine = (series: readonly (readonly number[])[], width: number, height: number): string[] => {
  const all = series.flatMap(s => finite(s))
  if (all.length === 0 || width < 1 || height < 1) return []
  const lo = Math.min(...all)
  const hi = Math.max(...all)
  const px = width * 2
  const py = height * 4
  const cells = Array.from({ length: height }, () => new Array<number>(width).fill(0))
  const plot = (x: number, y: number) => {
    const row = cells[Math.floor(y / 4)]
    if (row) row[Math.floor(x / 2)]! |= BRAILLE_BITS[x % 2]![y % 4]!
  }
  for (const s of series) {
    const nums = finite(s)
    if (nums.length === 0) continue
    let prev = -1
    for (let x = 0; x < px; x++) {
      const t = nums.length === 1 ? 0 : (x / (px - 1)) * (nums.length - 1)
      const i = Math.min(Math.floor(t), nums.length - 1)
      const a = nums[i]!
      const b = nums[Math.min(i + 1, nums.length - 1)]!
      const v = a + (b - a) * (t - i)
      const y = hi === lo ? Math.floor(py / 2) : Math.round(((hi - v) / (hi - lo)) * (py - 1))
      const from = prev < 0 ? y : prev
      for (let k = Math.min(from, y); k <= Math.max(from, y); k++) plot(x, k)
      prev = y
    }
  }
  return cells.map(row => row.map(bits => String.fromCodePoint(0x2800 + bits)).join(''))
}

export type BarItem = { label: string; value: number }

export const hbar = (items: readonly BarItem[], width: number): string[] => {
  if (items.length === 0) return []
  const labelW = Math.min(Math.max(...items.map(i => strWidth(i.label))), Math.max(4, Math.floor(width / 3)))
  const values = items.map(i => String(i.value))
  const valueW = Math.max(...values.map(v => v.length))
  const barW = Math.max(1, width - labelW - valueW - 2)
  const max = Math.max(...items.map(i => i.value), 0) || 1
  return items.map((item, i) => {
    const label = padEnd(clip(item.label, labelW), labelW)
    const b = bar(item.value / max, barW)
    return `${label} ${b.padEnd(barW)} ${padStart(values[i]!, valueW)}`
  })
}
