import type { DiagramResult } from '../contracts'
import { type Row, bodyLines, clip, fail, finish, series, summarizeList } from './text'

export const drawTimeline = (source: string, columns: number): DiagramResult => {
  const lines = bodyLines(source, /^timeline\b/i).slice(1)
  if (columns < 12) return fail('timeline', `too narrow: needs 12 cols, have ${columns}`)
  const rows: Row[] = []
  const periods: string[] = []
  let section = -1
  const event = (text: string, hue: number) => rows.push([['├─ ', 'muted'], [clip(text, columns - 3), series(hue)]])
  for (const raw of lines) {
    const line = raw.trim()
    const title = /^title\s+(.+)$/i.exec(line)
    const sec = /^section\s+(.+)$/i.exec(line)
    if (title) rows.push([[clip(title[1]!, columns), 'accent']])
    else if (sec) {
      section++
      rows.push([[clip(sec[1]!, columns), 'heading']])
    } else if (line.startsWith(':') && periods.length) {
      for (const e of line.split(':').map(s => s.trim()).filter(Boolean)) event(e, section >= 0 ? section : periods.length - 1)
    } else {
      const [period, ...events] = line.split(':').map(s => s.trim())
      if (!period) continue
      periods.push(period)
      rows.push([['● ', series(section >= 0 ? section : periods.length - 1)], [clip(period, columns - 2), 'accent']])
      for (const e of events.filter(Boolean)) event(e, section >= 0 ? section : periods.length - 1)
    }
  }
  if (rows.length === 0) return fail('timeline', 'empty timeline')
  const tidy = rows.map((row, i) => {
    const next = rows[i + 1]
    const isEvent = row[0]![0] === '├─ '
    return isEvent && (!next || next[0]![0] !== '├─ ') ? ([['╰─ ', 'muted'], row[1]!] as Row) : row
  })
  return finish('timeline', tidy, `timeline: ${periods.length} periods: ${summarizeList(periods)}`, columns)
}
