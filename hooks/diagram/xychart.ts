import { setChartSize } from '../vendor/mermaid-text.js'
import { strWidth } from './text'

const XAXIS = /^(\s*x-axis\b[^[\n]*\[)([^\]\n]*)\]/m
const BAR_SERIES = /^\s*bar\b[^[\n]*\[([^\]\n]*)\]/m
const SERIES_LINE = /^\s*(bar|line)\b.*$/gm
const HORIZONTAL = /^\s*xychart(-beta)?\s+horizontal/m
const VALUE_ROW = /^\s*-?[\d.,]+[kMG%]?\s*[┤┼+|]/

export const categoryLabels = (source: string): string[] => {
  const list = XAXIS.exec(source)?.[2]
  if (list === undefined) return []
  return list.split(',').map(item => item.trim().replace(/^"|"$/g, ''))
}

export const unquoteCategories = (source: string): string =>
  source.replace(XAXIS, (_all, head: string, list: string) => {
    const flat = list.replace(/"([^"]*)"/g, (_q, inner: string) => inner.replaceAll(',', ' '))
    return `${head}${flat}]`
  })

export const chartWidth = (columns: number, source = ''): number => {
  const floor = Math.max(24, Math.min(60, columns - 12))
  const names = categoryLabels(source).filter(Boolean)
  if (names.length === 0) return floor
  const widest = names.reduce((m, n) => Math.max(m, strWidth(n)), 0)
  const wanted = names.length * (widest + 1)
  const ceiling = Math.max(floor, columns - 12)
  return Math.max(floor, Math.min(wanted, ceiling))
}

const isBlankish = (ch: string | undefined): boolean => ch === undefined || ch === ' ' || ch === '·'

export const labelBars = (art: string, source: string): string => {
  const single = (source.match(SERIES_LINE) ?? []).length === 1
  const values = BAR_SERIES.exec(source)?.[1]?.split(',').map(v => v.trim())
  if (!single || !values || HORIZONTAL.test(source)) return art
  const rows = art.split('\n').map(line => [...line])
  let axisRow = rows.length - 1
  while (axisRow >= 0 && !rows[axisRow]!.includes('┬')) axisRow--
  if (axisRow < 0) return art
  const columns = rows[axisRow]!.reduce<number[]>((acc, ch, x) => (ch === '┬' ? [...acc, x] : acc), [])
  if (columns.length !== values.length) return art
  columns.forEach((x, k) => {
    const glyphs = [...values[k]!]
    const barTop = rows.findIndex(r => r[x] === '█')
    const target = (barTop < 0 ? axisRow : barTop) - 1
    const line = rows[target]
    if (!line || target < 0) return
    const start = x - ((glyphs.length - 1) >> 1)
    while (line.length < start + glyphs.length) line.push(' ')
    if (!glyphs.every((_g, i) => isBlankish(line[start + i]))) return
    glyphs.forEach((g, i) => {
      line[start + i] = g
    })
  })
  return rows.map(r => r.join('').trimEnd()).join('\n')
}

const ticksEvenlySpaced = (art: string): boolean => {
  const at: number[] = []
  art.split('\n').forEach((line, i) => {
    if (VALUE_ROW.test(line)) at.push(i)
  })
  if (at.length < 3) return true
  const gap = at[1]! - at[0]!
  return at.slice(1).every((row, i) => i === 0 || row - at[i]! === gap)
}

export const renderChart = (source: string, width: number, render: (text: string) => string): string => {
  const preferred = Math.max(8, Math.min(20, Math.round(width * 0.3)))
  const offsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]
  for (const off of offsets) {
    const height = preferred + off
    if (height < 6) continue
    setChartSize(width, height)
    const art = render(source)
    if (ticksEvenlySpaced(art)) return art
  }
  setChartSize(width, preferred)
  return render(source)
}
