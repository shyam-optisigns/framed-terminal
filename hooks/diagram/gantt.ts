import type { DiagramResult } from '../contracts'
import { type Row, bodyLines, clip, fail, finish, padEnd, series, strWidth } from './text'

type Task = { name: string; section: number; start: number; end: number; tags: string[]; milestone: boolean }

const DAY = 86400000
const TAGS = new Set(['done', 'active', 'crit', 'milestone'])
const UNITS: Record<string, number> = { s: 1 / 86400, m: 1 / 1440, h: 1 / 24, d: 1, w: 7, M: 30, y: 365 }

const dateParser = (format: string): ((s: string) => number | null) => {
  const order: string[] = []
  const pattern = format.replace(/YYYY|MM|DD/g, token => {
    order.push(token)
    return token === 'YYYY' ? '(\\d{4})' : '(\\d{1,2})'
  })
  const re = new RegExp(`^${pattern.replace(/[-/.]/g, c => `\\${c}`)}$`)
  return s => {
    const m = re.exec(s)
    if (!m) return null
    const part = (token: string) => Number(m[order.indexOf(token) + 1])
    return Date.UTC(part('YYYY'), part('MM') - 1, part('DD')) / DAY
  }
}

const isoDate = (days: number): string => new Date(Math.round(days) * DAY).toISOString().slice(0, 10)

const duration = (s: string): number | null => {
  const m = /^(\d+(?:\.\d+)?)([smhdwMy])$/.exec(s)
  return m ? Number(m[1]) * UNITS[m[2]!]! : null
}

export const drawGantt = (source: string, columns: number): DiagramResult => {
  const lines = bodyLines(source, /^gantt\b/i).slice(1)
  let parse = dateParser('YYYY-MM-DD')
  let title = ''
  const sections: string[] = []
  const tasks: Task[] = []
  const ids = new Map<string, Task>()
  for (const raw of lines) {
    const line = raw.trim()
    const kv = /^(title|dateFormat|section)\s+(.+)$/.exec(line)
    if (kv) {
      if (kv[1] === 'title') title = kv[2]!.trim()
      else if (kv[1] === 'dateFormat') parse = dateParser(kv[2]!.trim())
      else sections.push(kv[2]!.trim())
      continue
    }
    const colon = line.indexOf(':')
    if (colon < 1 || /^(axisFormat|tickInterval|excludes|includes|todayMarker|weekday|weekend|inclusiveEndDates|topAxis)\b/.test(line)) continue
    const fields = line.slice(colon + 1).split(',').map(f => f.trim()).filter(Boolean)
    const tags: string[] = []
    const dates: number[] = []
    let id = ''
    let length: number | null = null
    let after: string[] = []
    for (const f of fields) {
      const dep = /^after\s+(.+)$/.exec(f)
      if (TAGS.has(f)) tags.push(f)
      else if (dep) after = dep[1]!.split(/\s+/)
      else if (parse(f) !== null) dates.push(parse(f)!)
      else if (duration(f) !== null) length = duration(f)
      else id = f
    }
    const prev = tasks[tasks.length - 1]
    const fallback = prev ? prev.end : Math.min(...tasks.map(t => t.start), 0)
    const start = after.length ? Math.max(...after.map(a => ids.get(a)?.end ?? fallback)) : (dates[0] ?? fallback)
    const end = dates.length > 1 ? dates[1]! : start + (length ?? (tags.includes('milestone') ? 0 : 1))
    const task: Task = { name: line.slice(0, colon).trim(), section: Math.max(0, sections.length - 1), start, end, tags, milestone: tags.includes('milestone') || end === start }
    tasks.push(task)
    if (id) ids.set(id, task)
  }
  if (tasks.length === 0) return fail('gantt', 'no tasks')
  const lo = Math.min(...tasks.map(t => t.start))
  const hi = Math.max(...tasks.map(t => Math.max(t.end, t.start + 1)))
  const labelW = Math.min(Math.max(...tasks.map(t => strWidth(t.name) + 2), ...sections.map(strWidth)), Math.max(8, Math.floor(columns * 0.3)))
  const axisW = columns - labelW - 1
  if (axisW < 10) return fail('gantt', `too narrow: needs ${labelW + 11} cols, have ${columns}`)
  const scale = axisW / (hi - lo)
  const xOf = (d: number) => Math.min(axisW - 1, Math.round((d - lo) * scale))
  const longSpan = isoDate(lo).slice(0, 4) !== isoDate(hi).slice(0, 4)
  const stamp = (d: number) => (longSpan ? isoDate(d) : isoDate(d).slice(5))
  const stampW = stamp(lo).length
  const ticks = Math.max(2, Math.min(6, Math.floor(axisW / (stampW + 3))))
  const labelRow = new Array<string>(axisW).fill(' ')
  const ruler = new Array<string>(axisW).fill('─')
  for (let k = 0; k < ticks; k++) {
    const x = Math.round((k * (axisW - 1)) / (ticks - 1))
    const text = stamp(lo + (x / scale))
    const from = k === ticks - 1 ? Math.max(0, axisW - text.length) : x
    if (from + text.length > axisW || labelRow.slice(Math.max(0, from - 1), from + text.length + 1).some(c => c !== ' ')) continue
    ;[...text].forEach((ch, i) => (labelRow[from + i] = ch))
    ruler[x] = '┬'
  }
  const blank = ' '.repeat(labelW + 1)
  const rows: Row[] = []
  if (title) rows.push([[clip(title, columns), 'accent']])
  rows.push([[blank, null], [labelRow.join(''), 'muted']])
  rows.push([['─'.repeat(labelW), 'muted'], ['┼', 'muted'], [ruler.join(''), 'muted']])
  let lastSection = -1
  for (const t of tasks) {
    if (t.section !== lastSection && sections[t.section] !== undefined) {
      lastSection = t.section
      rows.push([[padEnd(clip(sections[t.section]!, labelW), labelW), 'heading'], ['│', 'muted']])
    }
    const x0 = xOf(t.start)
    const x1 = Math.max(x0 + 1, xOf(t.end))
    const glyph = t.milestone ? '◆' : t.tags.includes('done') ? '▓' : '█'
    const hue = t.tags.includes('crit') ? 'danger' : t.tags.includes('active') ? 'accent' : t.tags.includes('done') ? 'muted' : series(Math.max(0, t.section))
    const body = t.milestone ? glyph : glyph.repeat(x1 - x0)
    rows.push([
      [padEnd(clip(`  ${t.name}`, labelW), labelW), null],
      ['│', 'muted'],
      [' '.repeat(x0), null],
      [body, hue],
    ])
  }
  const alt = `gantt${title ? ` "${title}"` : ''}: ${tasks.length} tasks in ${Math.max(1, sections.length)} sections, ${isoDate(lo)} to ${isoDate(hi)}`
  return finish('gantt', rows, alt, columns)
}
