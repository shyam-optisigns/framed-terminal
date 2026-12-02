import type { DiagramResult } from '../contracts'
import { stripPreamble } from './meta'
import { cellWidth } from './text'

type Run = { text: string; color: string | null }

const widthOf = (text: string): number => Array.from(text).reduce((n, ch) => n + cellWidth(ch.codePointAt(0)!), 0)

const capText = (text: string, max: number): string => {
  const chars = Array.from(text.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim())
  if (widthOf(chars.join('')) <= max) return chars.join('')
  let out = ''
  for (const ch of chars) {
    if (widthOf(out + ch) > max - 1) break
    out += ch
  }
  return `${out.trimEnd()}…`
}

const stripNote = (label: string): string => label.replace(/\s*\([^)]*\)\s*$/, '').trim() || label

const PARTICIPANT = /^(\s*(?:participant|actor)\s+)([^\s]+)(\s+as\s+)(.+?)\s*$/i
const MESSAGE = /^(\s*[^\s:]+?\s*(?:-{1,2}>>|-{1,2}\)|-{1,2}x|-{1,2}>|<<-{1,2}>>)\s*\+?-?[^\s:]+?\s*:)(.*)$/

export const shortenSequence = (source: string, partMax: number, msgMax: number): string =>
  source
    .split('\n')
    .map(line => {
      const p = PARTICIPANT.exec(line)
      if (p) return `${p[1]}${p[2]}${p[3]}${capText(stripNote(p[4]!), partMax)}`
      const m = MESSAGE.exec(line)
      if (m) return `${m[1]} ${capText(m[2]!, msgMax)}`
      return line
    })
    .join('\n')

const linesToResult = (kind: string, rows: Run[][], alt: string): DiagramResult => {
  const lines = rows.map(r => r.map(x => x.text).join(''))
  const colors = rows.map(r => r.flatMap(x => Array.from(x.text).map(() => x.color)))
  return { ok: true, kind, lines, colors, alt }
}

const wrapRuns = (head: Run[], body: string, color: string | null, columns: number, indent: number): Run[][] => {
  const used = widthOf(head.map(h => h.text).join(''))
  if (columns - used < 12) {
    const rest = wrapRuns([{ text: ' '.repeat(indent), color: null }], body, color, columns, indent)
    return [head, ...rest]
  }
  const room = columns - used
  const words = body.split(/\s+/).filter(Boolean)
  const rows: Run[][] = []
  let line = ''
  let first = true
  const flush = () => {
    rows.push(first ? [...head, { text: line, color }] : [{ text: ' '.repeat(indent), color: null }, { text: line, color }])
    first = false
    line = ''
  }
  for (const word of words) {
    const limit = first ? room : Math.max(10, columns - indent)
    const next = line ? `${line} ${word}` : word
    if (widthOf(next) > limit && line) flush()
    line = line ? `${line} ${word}` : capText(word, first ? room : Math.max(10, columns - indent))
  }
  if (line || first) flush()
  return rows
}

export const sequenceSteps = (source: string, columns: number): DiagramResult | null => {
  const names = new Map<string, string>()
  const order: string[] = []
  const rows: Run[][] = []
  const lines = stripPreamble(source).split('\n').slice(1)
  for (const raw of lines) {
    const p = PARTICIPANT.exec(raw)
    if (p) {
      names.set(p[2]!, stripNote(p[4]!))
      if (!order.includes(p[2]!)) order.push(p[2]!)
      continue
    }
    const plain = /^\s*(?:participant|actor)\s+(\S+)\s*$/i.exec(raw)
    if (plain) {
      if (!order.includes(plain[1]!)) order.push(plain[1]!)
      continue
    }
  }
  const colorOf = (id: string): string => `series:${Math.max(0, order.indexOf(id)) % 8}`
  const nameOf = (id: string): string => names.get(id) ?? id
  const nameMax = Math.max(6, Math.min(28, Math.floor((columns - 12) / 2)))
  let step = 0
  for (const raw of lines) {
    const m = /^\s*([^\s:]+?)\s*(-{1,2}>>|-{1,2}\)|-{1,2}x|-{1,2}>|<<-{1,2}>>)\s*[+-]?([^\s:]+?)\s*:(.*)$/.exec(raw)
    if (!m) {
      const note = /^\s*note\s+(?:over|left of|right of)\s+[^:]+:(.*)$/i.exec(raw)
      if (note) rows.push(...wrapRuns([{ text: '     note: ', color: 'muted' }], note[1]!.trim(), 'muted', columns, 11))
      continue
    }
    const [, from, arrow, to, text] = m
    if (!order.includes(from!)) order.push(from!)
    if (!order.includes(to!)) order.push(to!)
    step++
    const reply = arrow!.startsWith('--')
    const num = `${String(step).padStart(2, ' ')}. `
    const head: Run[] = [
      { text: num, color: 'number' },
      { text: capText(nameOf(from!), nameMax), color: colorOf(from!) },
      { text: reply ? ' ⇠ ' : ' → ', color: 'muted' },
      { text: capText(nameOf(to!), nameMax), color: colorOf(to!) },
      { text: ': ', color: 'muted' },
    ]
    rows.push(...wrapRuns(head, text!.trim(), reply ? 'muted' : null, columns, num.length + 2))
  }
  if (step === 0) return null
  return linesToResult('sequence', rows, `sequence diagram as ${step} steps`)
}

const NODE = /^([A-Za-z0-9_.-]+)\s*(?:\[\[(.+?)\]\]|\[\((.+?)\)\]|\(\((.+?)\)\)|\[(.+?)\]|\((.+?)\)|\{\{(.+?)\}\}|\{(.+?)\}|>(.+?)\])?/
const ARROW = /\s*(?:-->|-\.->|==>|---|-\.-|===|--x|--o|<-->)\s*(?:\|([^|]*)\|)?\s*|\s*--\s+([^-]+?)\s+-->\s*/g

export const flowchartSteps = (source: string, columns: number): DiagramResult | null => {
  const labels = new Map<string, string>()
  const edges: { from: string; to: string; label: string }[] = []
  const body = stripPreamble(source).split('\n').slice(1)
  for (const raw of body) {
    for (const stmt of raw.split(';')) {
      const line = stmt.trim()
      if (!line || /^(?:subgraph|end|classDef|class|style|linkStyle|click|direction|%%)\b/i.test(line)) continue
      const parts: string[] = []
      const arrowLabels: string[] = []
      let last = 0
      ARROW.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = ARROW.exec(line))) {
        parts.push(line.slice(last, m.index))
        arrowLabels.push((m[1] ?? m[2] ?? '').trim())
        last = ARROW.lastIndex
      }
      parts.push(line.slice(last))
      const ids = parts.map(part => {
        const n = NODE.exec(part.trim())
        if (!n) return ''
        const label = n.slice(2).find(x => x !== undefined)
        if (label) labels.set(n[1]!, label.replace(/^"|"$/g, ''))
        return n[1]!
      })
      for (let i = 0; i + 1 < ids.length; i++) if (ids[i] && ids[i + 1]) edges.push({ from: ids[i]!, to: ids[i + 1]!, label: arrowLabels[i] ?? '' })
    }
  }
  if (edges.length === 0) return null
  const order: string[] = []
  for (const e of edges) for (const id of [e.from, e.to]) if (!order.includes(id)) order.push(id)
  const colorOf = (id: string): string => `series:${order.indexOf(id) % 8}`
  const nameOf = (id: string): string => labels.get(id) ?? id
  const rows: Run[][] = []
  edges.forEach((e, i) => {
    const num = `${String(i + 1).padStart(2, ' ')}. `
    const head: Run[] = [
      { text: num, color: 'number' },
      { text: capText(nameOf(e.from), Math.max(6, Math.min(30, Math.floor((columns - 12) / 2)))), color: colorOf(e.from) },
      { text: ' → ', color: 'muted' },
    ]
    const tail = `${nameOf(e.to)}${e.label ? `  (${e.label})` : ''}`
    rows.push(...wrapRuns(head, tail, colorOf(e.to), columns, num.length + 2))
  })
  return linesToResult('flowchart', rows, `flowchart as ${edges.length} steps`)
}
