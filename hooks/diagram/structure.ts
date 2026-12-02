import type { DiagramResult } from '../contracts'
import { bar } from './charts'
import { blockLines, fmtNum, unquote, wrap } from './canvas'
import { type Row, clip, fail, finish, padEnd, padStart, rowWidth, series, strWidth, summarizeList } from './text'

const frame = (head: Row, body: Row[], w: number): Row[] => {
  const iw = w - 4
  const used = rowWidth(head)
  const top: Row = [['┌─ ', 'muted'], ...head, [` ${'─'.repeat(Math.max(0, w - 5 - used))}┐`, 'muted']]
  const mid = body.map<Row>(r => [['│ ', 'muted'], ...r, [' '.repeat(Math.max(0, iw - rowWidth(r))), null], [' │', 'muted']])
  return [top, ...mid, [[`└${'─'.repeat(w - 2)}┘`, 'muted']]]
}

type Req = { kind: string; name: string; fields: [string, string][] }
type Rel = { from: string; rel: string; to: string }

export const drawRequirement = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^requirementdiagram\b/i, 'requirementDiagram').slice(1)
  const blocks: Req[] = []
  const rels: Rel[] = []
  let cur: Req | null = null
  for (const raw of lines) {
    const line = raw.trim()
    if (cur) {
      if (line === '}') {
        cur = null
        continue
      }
      const kv = /^([\w.]+)\s*:\s*(.*)$/.exec(line)
      if (!kv) return fail('requirement', `unrecognized field: ${clip(line, 40)}`)
      cur.fields.push([kv[1]!, unquote(kv[2]!)])
      continue
    }
    const open = /^(requirement|functionalRequirement|interfaceRequirement|performanceRequirement|physicalRequirement|designConstraint|element)\s+("[^"]+"|[^\s{]+)\s*\{?\s*(.*?)\s*(\})?$/i.exec(line)
    const fwd = /^("[^"]+"|\S+)\s+-\s+(\w+)\s+->\s+("[^"]+"|\S+)$/.exec(line)
    const back = /^("[^"]+"|\S+)\s+<-\s+(\w+)\s+-\s+("[^"]+"|\S+)$/.exec(line)
    if (fwd) rels.push({ from: unquote(fwd[1]!), rel: fwd[2]!, to: unquote(fwd[3]!) })
    else if (back) rels.push({ from: unquote(back[3]!), rel: back[2]!, to: unquote(back[1]!) })
    else if (open && line.includes('{')) {
      cur = { kind: open[1]!, name: unquote(open[2]!), fields: [] }
      blocks.push(cur)
      if (open[4] || open[3]) {
        const inline = (open[3] ?? '').split(/\s*[;]\s*/).filter(Boolean)
        for (const part of inline) {
          const kv = /^([\w.]+)\s*:\s*(.*)$/.exec(part)
          if (kv) cur.fields.push([kv[1]!, unquote(kv[2]!)])
        }
        if (open[4]) cur = null
      }
    } else if (/^(style|classDef|class)\b/.test(line)) continue
    else return fail('requirement', `unrecognized line: ${clip(line, 40)}`)
  }
  if (cur) return fail('requirement', `unclosed block: ${cur.name}`)
  if (blocks.length === 0 && rels.length === 0) return fail('requirement', 'no requirements')
  const w = Math.min(columns, 64)
  if (w < 20) return fail('requirement', `too narrow: needs 20 cols, have ${columns}`)
  const rows: Row[] = []
  blocks.forEach((b, i) => {
    const head: Row = [[`‹${b.kind}› `, 'muted'], [clip(b.name, w - 8 - strWidth(b.kind)), series(i)]]
    const body: Row[] = []
    for (const [k, v] of b.fields) {
      const lead = `${k}: `
      wrap(v, Math.max(4, w - 4 - strWidth(lead))).forEach((l, n) => body.push([[n === 0 ? lead : ' '.repeat(strWidth(lead)), 'muted'], [l, null]]))
      if (!v) body.push([[lead, 'muted']])
    }
    rows.push(...frame(head, body, w))
  })
  for (const r of rels) {
    const names = blocks.map(b => b.name)
    const a = Math.max(0, names.indexOf(r.from))
    const b = Math.max(0, names.indexOf(r.to))
    rows.push([[clip(r.from, Math.floor(columns * 0.3)), series(a)], [` ─${r.rel}─► `, 'muted'], [clip(r.to, Math.floor(columns * 0.3)), series(b)]])
  }
  const alt = `requirement diagram: ${blocks.length} items, ${rels.length} relations: ${summarizeList([...blocks.map(b => b.name), ...rels.map(r => `${r.from} ${r.rel} ${r.to}`)])}`
  return finish('requirement', rows, alt, columns)
}

type Cell = { label: string; span: number; space: boolean }

export const drawBlocks = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^block(-beta)?\b/i, 'block-beta').slice(1)
  const cells: Cell[] = []
  let n = 0
  let widest = 0
  let edges = 0
  const token = /(\w[\w-]*)(?:\["([^"]*)"\]|\[([^\]]*)\]|\(\(+"?([^")]*)"?\)+\)|\("?([^")]*)"?\)|\{"?([^}"]*)"?\})?(?::(\d+))?/g
  for (const raw of lines) {
    const line = raw.trim()
    const cols = /^columns\s+(\d+)$/i.exec(line)
    if (cols) {
      n = Number(cols[1])
      continue
    }
    if (/^(end|style|classDef|class|accTitle|accDescr)\b/i.test(line) || /^block:/i.test(line)) continue
    if (/-->|---|--\s/.test(line)) {
      edges++
      continue
    }
    let count = 0
    for (const m of line.matchAll(token)) {
      const id = m[1]!
      const label = m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6] ?? id
      cells.push({ label: label.trim(), span: Math.max(1, Number(m[7] ?? 1)), space: id === 'space' && !m[2] && !m[3] })
      count++
    }
    widest = Math.max(widest, count)
  }
  if (cells.every(c => c.space)) return fail('block', 'no blocks')
  const N = n > 0 ? n : Math.min(Math.max(widest, 1), 4)
  const cw = Math.min(24, Math.floor(columns / N))
  if (cw < 6) return fail('block', `too narrow: needs ${6 * N} cols, have ${columns}`)
  const grid: { cell: Cell; col: number; idx: number }[][] = [[]]
  let col = 0
  cells.forEach((cell, idx) => {
    const span = Math.min(cell.span, N)
    if (col + span > N) {
      grid.push([])
      col = 0
    }
    grid[grid.length - 1]!.push({ cell: { ...cell, span }, col, idx })
    col += span
    if (col >= N) {
      grid.push([])
      col = 0
    }
  })
  const rows: Row[] = []
  for (const gr of grid.filter(g => g.length > 0)) {
    const top: Row = []
    const mid: Row = []
    const bot: Row = []
    let at = 0
    for (const { cell, col: c, idx } of gr) {
      const gap = (c - at) * cw
      if (gap > 0) {
        for (const r of [top, mid, bot]) r.push([' '.repeat(gap), null])
      }
      at = c + cell.span
      const w = cell.span * cw - 1
      if (cell.space) {
        for (const r of [top, mid, bot]) r.push([' '.repeat(w + 1), null])
        continue
      }
      const label = clip(cell.label, w - 2)
      const lead = Math.floor((w - 2 - strWidth(label)) / 2)
      top.push([`┌${'─'.repeat(w - 2)}┐ `, 'muted'])
      mid.push(['│', 'muted'], [' '.repeat(lead) + label + ' '.repeat(w - 2 - lead - strWidth(label)), series(idx)], ['│ ', 'muted'])
      bot.push([`└${'─'.repeat(w - 2)}┘ `, 'muted'])
    }
    rows.push(top, mid, bot)
  }
  const real = cells.filter(c => !c.space)
  if (edges) rows.push([[`${edges} connection${edges === 1 ? '' : 's'} not drawn`, 'muted']])
  const alt = `block diagram: ${N} columns, ${real.length} blocks: ${summarizeList(real.map(c => c.label))}`
  return finish('block', rows, alt, columns)
}

export const drawRadar = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^radar(-beta)?\b/i, 'radar-beta').slice(1)
  let title = ''
  let min = 0
  let max: number | null = null
  const axes: { id: string; label: string }[] = []
  const curves: { id: string; label: string; values: number[] }[] = []
  const ref = /(\w+)(?:\["?([^"\]]*)"?\])?/g
  for (const raw of lines) {
    const line = raw.trim()
    const kv = /^(title|max|min|ticks|graticule|showLegend|accTitle|accDescr)\b\s*(.*)$/i.exec(line)
    if (kv) {
      const key = kv[1]!.toLowerCase()
      if (key === 'title') title = unquote(kv[2]!)
      else if (key === 'max' && Number.isFinite(Number(kv[2]))) max = Number(kv[2])
      else if (key === 'min' && Number.isFinite(Number(kv[2]))) min = Number(kv[2])
      continue
    }
    const ax = /^axis\s+(.+)$/i.exec(line)
    const cv = /^curves?\s+(.+)$/i.exec(line)
    if (ax) for (const m of ax[1]!.matchAll(ref)) axes.push({ id: m[1]!, label: (m[2] ?? m[1]!).trim() })
    else if (cv) {
      for (const m of cv[1]!.matchAll(/(\w+)(?:\["?([^"\]]*)"?\])?\s*\{([^}]*)\}/g)) {
        const parts = m[3]!.split(',').map(s => s.trim()).filter(Boolean)
        const keyed = parts.every(p => /^\w+\s*:/.test(p))
        const values = keyed
          ? axes.map(a => Number(parts.find(p => p.startsWith(`${a.id}:`) || p.startsWith(`${a.id} :`))?.split(':')[1]))
          : parts.map(Number)
        curves.push({ id: m[1]!, label: (m[2] ?? m[1]!).trim(), values })
      }
    } else return fail('radar', `unrecognized line: ${clip(line, 40)}`)
  }
  if (axes.length === 0) return fail('radar', 'no axes')
  if (curves.length === 0) return fail('radar', 'no curves')
  for (const c of curves) if (c.values.length !== axes.length || c.values.some(v => !Number.isFinite(v))) return fail('radar', `curve ${c.id} needs ${axes.length} numeric values`)
  const hi = max ?? Math.max(...curves.flatMap(c => c.values))
  const span = hi - min || 1
  const labelW = Math.min(Math.max(...axes.map(a => strWidth(a.label))), Math.floor(columns * 0.3))
  const vals = curves.flatMap(c => c.values.map(fmtNum))
  const valW = Math.max(...vals.map(v => v.length))
  const barW = Math.min(40, columns - labelW - valW - 2)
  if (barW < 4) return fail('radar', `too narrow: needs ${labelW + valW + 6} cols, have ${columns}`)
  const rows: Row[] = []
  if (title) rows.push([[clip(title, columns), 'accent']])
  const legend: Row = []
  curves.forEach((c, i) => legend.push(['■ ', series(i)], [`${c.label}   `, null]))
  rows.push(rowWidth(legend) <= columns ? legend : [[clip(curves.map(c => c.label).join(', '), columns), 'muted']])
  axes.forEach((a, ai) => {
    curves.forEach((c, ci) => {
      const v = c.values[ai]!
      const b = bar((v - min) / span, barW)
      rows.push([
        [padEnd(ci === 0 ? clip(a.label, labelW) : '', labelW), 'heading'],
        [' ', null],
        [padEnd(b, barW), series(ci)],
        [' ', null],
        [padStart(fmtNum(v), valW), 'number'],
      ])
    })
  })
  const alt = `radar chart${title ? ` "${title}"` : ''}: ${axes.map(a => a.label).join(', ')}; ${summarizeList(curves.map(c => `${c.label} ${c.values.map(fmtNum).join('/')}`))}`
  return finish('radar', rows, alt, columns)
}

type TNode = { label: string; value: number; own: boolean; children: TNode[] }

export const drawTreemap = (source: string, columns: number): DiagramResult => {
  const lines = blockLines(source, /^treemap(-beta)?\b/i, 'treemap-beta').slice(1)
  const roots: TNode[] = []
  const stack: { indent: number; node: TNode }[] = []
  for (const raw of lines) {
    if (!raw.trim() || /^\s*(title|accTitle|accDescr)\b/i.test(raw)) continue
    const indent = raw.length - raw.trimStart().length
    const m = /^(?:"([^"]*)"|([^:"]+?))\s*(?::::\w+)?\s*(?::\s*(-?\d+(?:\.\d+)?))?\s*$/.exec(raw.trim())
    if (!m) return fail('treemap', `unrecognized line: ${clip(raw.trim(), 40)}`)
    const node: TNode = { label: (m[1] ?? m[2] ?? '').trim(), value: m[3] === undefined ? 0 : Number(m[3]), own: m[3] !== undefined, children: [] }
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop()
    if (stack.length) stack[stack.length - 1]!.node.children.push(node)
    else roots.push(node)
    stack.push({ indent, node })
  }
  const sum = (n: TNode): number => {
    if (n.children.length) n.value = n.children.reduce((t, c) => t + sum(c), 0)
    return n.value
  }
  const total = roots.reduce((t, r) => t + sum(r), 0)
  if (roots.length === 0 || total <= 0) return fail('treemap', 'no values')
  const flat: { node: TNode; depth: number; hue: number }[] = []
  const walk = (n: TNode, depth: number, hue: number) => {
    flat.push({ node: n, depth, hue })
    for (const c of [...n.children].sort((a, b) => b.value - a.value)) walk(c, depth + 1, hue)
  }
  const ordered = [...roots].sort((a, b) => b.value - a.value)
  ordered.forEach((r, i) => walk(r, 0, i))
  const labelW = Math.min(Math.max(...flat.map(f => f.depth * 2 + strWidth(f.node.label))), Math.floor(columns * 0.4))
  const vals = flat.map(f => fmtNum(f.node.value))
  const valW = Math.max(...vals.map(v => v.length))
  const barW = columns - labelW - valW - 8
  if (barW < 4) return fail('treemap', `too narrow: needs ${labelW + valW + 12} cols, have ${columns}`)
  const max = ordered[0]!.value
  const rows: Row[] = flat.map((f, i) => {
    const pct = `${((f.node.value / total) * 100).toFixed(0)}%`
    const label = padEnd(' '.repeat(f.depth * 2) + clip(f.node.label, labelW - f.depth * 2), labelW)
    return [
      [label, f.node.children.length ? 'heading' : null],
      [' ', null],
      [padEnd(bar(Math.max(0, f.node.value) / max, barW), barW), series(f.hue)],
      [' ', null],
      [padStart(vals[i]!, valW), 'number'],
      [padStart(pct, 5), 'muted'],
    ]
  })
  const alt = `treemap: total ${fmtNum(total)}: ${summarizeList(ordered.map(r => `${r.label} ${fmtNum(r.value)}`))}`
  return finish('treemap', rows, alt, columns)
}
