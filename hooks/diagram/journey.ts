import type { DiagramResult, Rgb } from '../contracts'
import { blockLines, unquote } from './canvas'
import { type Row, clip, fail, finish, padEnd, rowWidth, series, strWidth, summarizeList } from './text'

type Task = { name: string; score: number; actors: string[]; section: number }

const scoreColor = (score: number): Rgb => (score <= 2 ? 'danger' : score === 3 ? 'warning' : 'success')

export const drawJourney = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^journey\b/i, 'journey').slice(1)
  let title = ''
  const sections: string[] = []
  const tasks: Task[] = []
  const actors: string[] = []
  for (const raw of lines) {
    const line = raw.trim()
    const kv = /^(title|section)\s+(.+)$/i.exec(line)
    if (kv) {
      if (kv[1]!.toLowerCase() === 'title') title = unquote(kv[2]!)
      else sections.push(unquote(kv[2]!))
      continue
    }
    if (/^(accTitle|accDescr)\b/i.test(line)) continue
    const parts = line.split(':').map(s => s.trim())
    if (parts.length < 2 || !parts[0]) return fail('journey', `unrecognized line: ${clip(line, 40)}`)
    const score = Number(parts[1])
    if (!Number.isFinite(score) || parts[1] === '') return fail('journey', `invalid score in: ${clip(line, 40)}`)
    const who = (parts[2] ?? '').split(',').map(s => s.trim()).filter(Boolean)
    for (const a of who) if (!actors.includes(a)) actors.push(a)
    tasks.push({ name: parts[0], score: Math.max(1, Math.min(5, Math.round(score))), actors: who, section: sections.length - 1 })
  }
  if (tasks.length === 0) return fail('journey', 'no tasks')
  if (columns < 24) return fail('journey', `too narrow: needs 24 cols, have ${columns}`)
  const nameW = Math.min(Math.max(...tasks.map(t => strWidth(t.name))), Math.max(8, Math.floor(columns * 0.4)))
  const rows: Row[] = []
  if (title) rows.push([[clip(title, columns), 'accent']])
  if (actors.length) {
    const row: Row = [['actors ', 'muted']]
    actors.forEach((a, i) => {
      row.push([`‹${a}›`, series(i)], [' ', null])
    })
    rows.push(rowWidth(row) <= columns ? row : [[clip(`actors ${actors.join(', ')}`, columns), 'muted']])
  }
  let current = -2
  for (const t of tasks) {
    if (t.section !== current) {
      current = t.section
      if (current >= 0) rows.push([['▸ ', series(current)], [clip(sections[current]!, columns - 2), 'heading']])
    }
    const indent = current >= 0 ? '  ' : ''
    const row: Row = [
      [indent, null],
      [padEnd(clip(t.name, nameW), nameW), null],
      [' ', null],
      ['●'.repeat(t.score), scoreColor(t.score)],
      ['○'.repeat(5 - t.score), 'muted'],
      [` ${t.score}`, scoreColor(t.score)],
    ]
    const chips: Seg2[] = t.actors.map(a => [` ‹${clip(a, 12)}›`, series(actors.indexOf(a))])
    const left = columns - rowWidth(row)
    const need = chips.reduce((n, c) => n + strWidth(c[0]), 0)
    if (need <= left) row.push(...chips)
    rows.push(row)
    if (need > left && chips.length) {
      let line: Row = [[indent + '  ', null]]
      for (const c of chips) {
        if (rowWidth(line) + strWidth(c[0]) > columns) {
          rows.push(line)
          line = [[indent + '  ', null]]
        }
        line.push(c)
      }
      rows.push(line)
    }
  }
  const avg = tasks.reduce((n, t) => n + t.score, 0) / tasks.length
  rows.push([[`average ${avg.toFixed(1)} / 5 over ${tasks.length} tasks`, 'muted']])
  const alt = `user journey${title ? ` "${title}"` : ''}: ${summarizeList(tasks.map(t => `${t.name} ${t.score}/5`))}`
  return finish('journey', rows, alt, columns)
}

type Seg2 = readonly [string, Rgb | null]
