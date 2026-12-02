import type { DiagramResult } from '../contracts'
import { type Row, type Seg, bodyLines, clip, fail, finish, series, strWidth, summarizeList } from './text'

type Event = { kind: 'commit' | 'branch' | 'merge' | 'pick'; lane: number; other: number; label: string; tag: string }

const attrs = (rest: string): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const m of rest.matchAll(/(\w+)\s*:\s*"([^"]*)"/g)) out[m[1]!] = m[2]!
  return out
}

export const drawGitGraph = (source: string, columns: number): DiagramResult => {
  const lines = bodyLines(source, /^gitgraph\b/i).slice(1)
  const names = ['main']
  let current = 0
  let counter = 0
  const events: Event[] = []
  const laneOf = (name: string): number => {
    const found = names.indexOf(name)
    if (found >= 0) return found
    names.push(name)
    return names.length - 1
  }
  for (const raw of lines) {
    const line = raw.trim()
    const [cmd = '', ...words] = line.split(/\s+/)
    const rest = words.join(' ')
    const a = attrs(rest)
    if (cmd === 'commit') {
      counter++
      events.push({ kind: 'commit', lane: current, other: -1, label: a.id ?? a.msg ?? `c${counter}`, tag: a.tag ?? '' })
    } else if (cmd === 'branch') {
      const name = words[0] ?? ''
      if (name && !names.includes(name)) {
        const parent = current
        current = laneOf(name)
        events.push({ kind: 'branch', lane: parent, other: current, label: `branch ${name}`, tag: '' })
      }
    } else if (cmd === 'checkout' || cmd === 'switch') current = laneOf(words[0] ?? 'main')
    else if (cmd === 'merge') {
      const from = laneOf(words[0] ?? '')
      if (from !== current) events.push({ kind: 'merge', lane: current, other: from, label: a.id ?? `merge ${words[0]}`, tag: a.tag ?? '' })
    } else if (cmd === 'cherry-pick') events.push({ kind: 'pick', lane: current, other: -1, label: `cherry-pick ${a.id ?? ''}`.trim(), tag: a.tag ?? '' })
  }
  if (events.length === 0) return fail('gitgraph', 'no commits')
  const width = names.length * 2 - 1
  const labelAt = width + 2
  if (labelAt + 6 > columns) return fail('gitgraph', `too wide: needs ${labelAt + 6} cols, have ${columns}`)
  const active = names.map((_, i) => i === 0)
  const rows: Row[] = []
  for (const ev of events) {
    const cells: Seg[] = Array.from({ length: width }, () => [' ', null] as Seg)
    const put = (x: number, ch: string, hue: number | null) => (cells[x] = [ch, hue === null ? 'muted' : series(hue)])
    active.forEach((on, i) => on && put(i * 2, '│', i))
    if (ev.kind === 'commit' || ev.kind === 'pick') {
      active[ev.lane] = true
      put(ev.lane * 2, '●', ev.lane)
    } else {
      const left = Math.min(ev.lane, ev.other) * 2
      const right = Math.max(ev.lane, ev.other) * 2
      for (let x = left + 1; x < right; x++) put(x, cells[x]![0] === '│' ? '┼' : '─', ev.other)
      if (ev.kind === 'branch') {
        put(left, '├', ev.lane)
        put(right, '╮', ev.other)
        active[ev.other] = true
      } else {
        const fromRight = ev.other > ev.lane
        put(ev.lane * 2, '●', ev.lane)
        put(ev.other * 2, fromRight ? '╯' : '╰', ev.other)
        active[ev.other] = false
      }
    }
    const tag = ev.tag ? ` (${ev.tag})` : ''
    const branch = `  ${names[ev.kind === 'branch' ? ev.other : ev.lane]}`
    const room = columns - labelAt
    const text = clip(ev.label + tag, Math.max(4, room - strWidth(branch)))
    rows.push([...cells, [' '.repeat(2), null], [text, null], [clip(branch, Math.max(0, room - strWidth(text) - 2)), 'muted']])
  }
  const commits = events.filter(e => e.kind === 'commit').length
  const alt = `git graph: ${commits} commits on ${names.length} branches (${summarizeList(names)})`
  return finish('gitgraph', rows, alt, columns)
}
