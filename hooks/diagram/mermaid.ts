import type { DiagramResult } from '../contracts'
import { renderMermaidAscii } from '../vendor/mermaid-text.js'
import { detectKind, stripPreamble, summarize } from './meta'
import { paint } from './paint'
import { cellWidth, fail, maxWidth } from './text'
import { flowchartSteps, sequenceSteps, shortenSequence } from './steps'
import { chartWidth, labelBars, renderChart, unquoteCategories } from './xychart'

const PAD = '﷐'
const MAX_SOURCE = 8000
const DIRECTION = /^(\s*(?:flowchart|graph))(?:[ \t]+(LR|RL|TD|TB|BT))?(?=[ \t]*(?:;|\n|$))/i
const QUOTED_LABEL = /(-[-.=]+\s*)"([^"\n]+)"(\s*[-.=]+>)/g
const PIPED_LABEL = /\|([^|\n]+)\|/g

const pad = (source: string): string => Array.from(source).map(ch => (cellWidth(ch.codePointAt(0)!) === 2 ? ch + PAD : ch)).join('')

const cap = (label: string, max: number): string => {
  const chars = Array.from(label.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim())
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('')
}

const shorten = (source: string, max: number): string =>
  source
    .replace(QUOTED_LABEL, (_m, before: string, text: string, after: string) => before + '"' + cap(text, max) + '"' + after)
    .replace(PIPED_LABEL, (_m, text: string) => '|' + cap(text, max) + '|')

const flip = (source: string): string | null => {
  const m = DIRECTION.exec(source)
  return m ? source.replace(DIRECTION, `$1 ${/^(LR|RL)$/i.test(m[2] ?? '') ? 'TD' : 'LR'}`) : null
}

const tidy = (art: string): string =>
  art
    .replaceAll(PAD, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/▶/g, '►')
    .replace(/◀/g, '◄')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\s+$/g, '')

/** Puts a space between an edge label and the box side or arrow it touches, inserting a whole column so nothing else shifts out of line. */
const breathe = (art: string): string => {
  const rows = art.split('\n').map(l => Array.from(l))
  const word = /[\p{L}\p{N})"'.]/u
  const canInsert = (row: number, k: number): boolean =>
    rows.every((r, i) => i === row || k >= r.length || r[k] === ' ' || r[k] === '─' || (k > 0 && r[k - 1] === ' ' && r[k] === undefined))
  const insert = (row: number, k: number): void => {
    rows.forEach((r, i) => {
      if (k > r.length) return
      const fill = i === row ? ' ' : r[k - 1] === '─' && r[k] === '─' ? '─' : ' '
      r.splice(k, 0, fill)
    })
  }
  for (let row = 0; row < rows.length; row++) {
    for (let k = 1; k < rows[row]!.length; k++) {
      const r = rows[row]!
      const a = r[k - 1]!
      const b = r[k]!
      const touchesBox = ('├┤│'.includes(a) || a === '─') && word.test(b)
      const touchesArrow = word.test(a) && (b === '►' || b === '◄' || (b === '─' && (r[k + 1] === '►' || r[k + 1] === '◄')))
      if ((touchesBox || touchesArrow) && canInsert(row, k)) {
        insert(row, k)
        k++
      }
    }
  }
  return rows.map(r => r.join('').replace(/\s+$/, '')).join('\n')
}

const draw = (source: string, kind: string, columns: number): string => {
  const text = pad(kind === 'xychart' ? unquoteCategories(stripPreamble(source)) : stripPreamble(source)).replace(/(-->|-\.->|==>|---|-\.-|===)[ \t]+\|/g, '$1|')
  const sideways = /^\s*(?:flowchart|graph)\s+(?:LR|RL)\b/im.test(text)
  const squash = (out: string): string => (sideways ? out.split('\n').filter(l => !/^[\s│]+$/.test(l) || l.trim() === '').join('\n') : out)
  const render = (t: string) => squash(renderMermaidAscii(t, { useAscii: false, colorMode: 'none', paddingX: 4, paddingY: sideways ? 0 : 1 }))
  if (kind !== 'xychart') return kind === 'flowchart' ? breathe(tidy(render(text))) : tidy(render(text))
  return tidy(labelBars(renderChart(text, chartWidth(columns, text), render), text))
}

export const drawMermaid = (source: string, columns: number): DiagramResult => {
  const kind = detectKind(source)
  if (source.length > MAX_SOURCE) return fail(kind, `diagram source too large: ${source.length} chars, limit ${MAX_SOURCE}`)
  const flipped = kind === 'flowchart' ? flip(stripPreamble(source)) : null
  const variants = kind === 'sequence'
    ? [source, shortenSequence(source, 24, 48), shortenSequence(source, 18, 32)]
    : [source, ...(flipped ? [flipped] : [])].flatMap(base => [base, shorten(base, 24), shorten(base, 12)])
  let need = Infinity
  let error = ''
  const seen = new Set<string>()
  for (const variant of variants) {
    if (seen.has(variant)) continue
    seen.add(variant)
    try {
      const art = draw(variant, kind, columns)
      const lines = art.split('\n')
      const wide = maxWidth(lines)
      if (wide <= columns) return { ok: true, kind, lines, colors: paint(lines), alt: summarize(kind, source) }
      need = Math.min(need, wide)
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
  }
  if (need < Infinity && columns >= 30) {
    const steps = kind === 'sequence' ? sequenceSteps(source, columns) : kind === 'flowchart' ? flowchartSteps(source, columns) : null
    if (steps && steps.ok && maxWidth(steps.lines) <= columns) {
      const note = `too wide for ${columns} cols (needs ${need}), shown as steps`
      return { ...steps, lines: [note, ...steps.lines], colors: [Array.from(note).map(() => 'muted'), ...(steps.colors ?? steps.lines.map(l => Array.from(l).map(() => null)))] }
    }
  }
  return fail(kind, need < Infinity ? `too wide: needs ${need} cols, have ${columns}` : `cannot render ${kind || 'diagram'}: ${error || 'unsupported syntax'}`)
}
