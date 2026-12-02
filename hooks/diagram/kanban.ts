import type { DiagramResult, Rgb } from '../contracts'
import { blockLines, unquote, wrap } from './canvas'
import { type Row, clip, fail, finish, padEnd, rowWidth, series, strWidth, summarizeList } from './text'

type Card = { text: string; meta: [string, string][] }
type Column = { title: string; cards: Card[] }

const parseMeta = (raw: string): [string, string][] =>
  raw
    .split(/,(?=\s*[\w-]+\s*:)/)
    .map(part => {
      const i = part.indexOf(':')
      return i < 0 ? null : ([part.slice(0, i).trim(), unquote(part.slice(i + 1))] as [string, string])
    })
    .filter((p): p is [string, string] => p !== null && p[0] !== '')

const NODE = /^(?:([\w.-]+))?\s*(?:\[(.*?)\])?\s*(?:@\{(.*)\})?\s*$/

const priorityColor = (value: string): Rgb => {
  const v = value.toLowerCase()
  if (v.includes('high')) return 'danger'
  if (v.includes('med')) return 'warning'
  return 'info'
}

const box = (title: string, count: number, body: Row[], w: number, hue: number): Row[] => {
  const iw = w - 4
  const label = clip(`${title} ${count}`, w - 5)
  const top: Row = [['┌─ ', 'muted'], [label, series(hue)], [` ${'─'.repeat(Math.max(0, w - 5 - strWidth(label)))}┐`, 'muted']]
  const mid = body.map<Row>(r => [['│ ', 'muted'], ...r, [' '.repeat(Math.max(0, iw - rowWidth(r))), null], [' │', 'muted']])
  return [top, ...mid, [[`└${'─'.repeat(w - 2)}┘`, 'muted']]]
}

export const drawKanban = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^kanban\b/i, 'kanban').slice(1)
  const cols: Column[] = []
  let base = -1
  for (const raw of lines) {
    if (!raw.trim()) continue
    const indent = raw.length - raw.trimStart().length
    const m = NODE.exec(raw.trim())
    if (!m || (!m[1] && !m[2])) return fail('kanban', `unrecognized line: ${clip(raw.trim(), 40)}`)
    const text = unquote(m[2] ?? m[1] ?? '')
    if (base < 0 || indent <= base) {
      base = indent
      cols.push({ title: text, cards: [] })
    } else if (cols.length) cols[cols.length - 1]!.cards.push({ text, meta: m[3] ? parseMeta(m[3]) : [] })
  }
  if (cols.length === 0) return fail('kanban', 'no columns')
  if (columns < 16) return fail('kanban', `too narrow: needs 16 cols, have ${columns}`)
  const side = Math.floor((columns - (cols.length - 1)) / cols.length) >= 22
  const w = side ? Math.floor((columns - (cols.length - 1)) / cols.length) : Math.min(columns, 64)
  const iw = w - 4
  const bodies = cols.map(col => {
    const out: Row[] = []
    col.cards.forEach((card, i) => {
      if (i > 0) out.push([])
      wrap(card.text, iw - 2).forEach((l, k) => out.push([[k === 0 ? '▪ ' : '  ', 'muted'], [l, null]]))
      if (card.meta.length) {
        let line: Row = [['  ', null]]
        for (const [k, v] of card.meta) {
          const chip = clip(`‹${k === 'priority' || k === 'ticket' ? v : `${k} ${v}`}›`, iw - 2)
          const color: Rgb = k === 'priority' ? priorityColor(v) : 'muted'
          if (rowWidth(line) + strWidth(chip) + 1 > iw && line.length > 1) {
            out.push(line)
            line = [['  ', null]]
          }
          line.push([chip, color], [' ', null])
        }
        out.push(line)
      }
    })
    return out
  })
  const rows: Row[] = []
  if (side) {
    const height = Math.max(...bodies.map(b => b.length))
    const boxes = cols.map((col, i) => box(col.title, col.cards.length, [...bodies[i]!, ...Array.from({ length: height - bodies[i]!.length }, (): Row => [])], w, i))
    for (let r = 0; r < boxes[0]!.length; r++) rows.push(boxes.flatMap((b, i) => (i ? [[' ', null] as const, ...b[r]!] : b[r]!)))
  } else cols.forEach((col, i) => rows.push(...box(col.title, col.cards.length, bodies[i]!.length ? bodies[i]! : [[[padEnd('', 0), null]]], w, i)))
  const alt = `kanban board: ${summarizeList(cols.map(c => `${c.title} (${c.cards.length}): ${c.cards.map(k => k.text).join('; ')}`))}`
  return finish('kanban', rows, alt, columns)
}
