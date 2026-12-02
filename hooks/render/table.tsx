import type { RenderNode } from 'claude-code'
import { styleOf, type Block, type Inline, type RenderCtx } from '../contracts'
import { flattenInline, inlinePlain, segNodes } from './inline'
import { tableMarkdown } from './md'
import { segsLongestWord, segsPlain, segsWidth, wrapSegs, type Seg } from './seg'
import { fillOf, borderProps, mutedProps, tint } from './style'
import { padSplit, repeat, spaces, strWidth, widestChar } from './width'

type TableBlock = Extract<Block, { type: 'table' }>

export const MIN_WORD_CAP = 40
export const FALLBACK_WORD_CAP = 12
export const ART_COLUMNS = 100
export const NODE_BUDGET = 12000
export const CHAR_BUDGET = 80000
export const BUTTONS_WIDTH = 24

type Prepared = {
  ncols: number
  header: Seg[][]
  rows: Seg[][][]
  links: string[]
}

const prepare = (node: TableBlock, ctx: RenderCtx): Prepared => {
  const tk = ctx.theme.tokens
  const links: string[] = []
  const opts = { links, flat: true }
  const ncols = Math.max(node.header.length, node.align.length, ...node.rows.map(r => r.length), 1)
  const fill = (cells: Seg[][]): Seg[][] => {
    while (cells.length < ncols) cells.push([])
    return cells
  }
  const header = fill(node.header.map(c => flattenInline(c, ctx, { bold: true, color: tk.tableHeader }, opts)))
  const rows = node.rows.map(r => fill(r.map(c => flattenInline(c, ctx, {}, opts))))
  return { ncols, header, rows, links }
}

type Measure = { naturals: number[]; mins: number[] }

const measure = (p: Prepared, cap: number): Measure => {
  const naturals: number[] = []
  const mins: number[] = []
  for (let c = 0; c < p.ncols; c++) {
    let nat = 1
    let word = 1
    let wide = 1
    const all = [p.header[c]!, ...p.rows.map(r => r[c]!)]
    for (const segs of all) {
      nat = Math.max(nat, segsWidth(segs))
      word = Math.max(word, segsLongestWord(segs))
      wide = Math.max(wide, widestChar(segsPlain(segs)))
    }
    naturals.push(nat)
    mins.push(Math.min(nat, Math.max(Math.min(word, cap), wide)))
  }
  return { naturals, mins }
}

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0)

export const fitWidths = (naturals: readonly number[], mins: readonly number[], avail: number): number[] | null => {
  if (sum(naturals) <= avail) return [...naturals]
  if (sum(mins) > avail) return null
  const w = [...naturals]
  let total = sum(w)
  while (total > avail) {
    let idx = -1
    for (let i = 0; i < w.length; i++) {
      if (w[i]! > mins[i]! && (idx < 0 || w[i]! > w[idx]!)) idx = i
    }
    if (idx < 0) return null
    const second = w.reduce((best, v, i) => (i !== idx && v > mins[i]! && v > best ? v : best), 0)
    const target = Math.max(mins[idx]!, second, w[idx]! - (total - avail))
    const cut = Math.max(1, w[idx]! - target)
    w[idx] = w[idx]! - cut
    total -= cut
  }
  return w
}

type Rule = readonly [string, string, string, string]

type Frame = {
  l: string
  m: string
  r: string
  pad: number
  top: Rule | null
  head: Rule | null
  row: Rule | null
  rowAlways: boolean
  bottom: Rule | null
}

const FRAMES: Record<RenderStyleTable, Frame> = {
  box: {
    l: '│', m: '│', r: '│', pad: 1,
    top: ['─', '╭', '┬', '╮'], head: ['═', '╞', '╪', '╡'], row: ['─', '├', '┼', '┤'], rowAlways: false, bottom: ['─', '╰', '┴', '╯'],
  },
  rules: {
    l: '', m: '  ', r: '', pad: 0,
    top: null, head: ['─', '', '──', ''], row: ['─', '', '──', ''], rowAlways: true, bottom: null,
  },
  grid: {
    l: '', m: ' │ ', r: '', pad: 0,
    top: null, head: ['━', '', '━┿━', ''], row: null, rowAlways: false, bottom: null,
  },
  fill: {
    l: '', m: '  ', r: '', pad: 1,
    top: null, head: null, row: null, rowAlways: false, bottom: null,
  },
  minimal: {
    l: '', m: '  ', r: '', pad: 0,
    top: null, head: ['─', '', '──', ''], row: null, rowAlways: false, bottom: null,
  },
}

type RenderStyleTable = 'fill' | 'box' | 'rules' | 'grid' | 'minimal'

const chrome = (n: number, f: Frame): number => strWidth(f.l) + strWidth(f.r) + (n - 1) * strWidth(f.m) + 2 * f.pad * n

export const tableNaturalWidth = (node: TableBlock, ctx: RenderCtx): number => {
  const p = prepare(node, ctx)
  return sum(measure(p, MIN_WORD_CAP).naturals) + chrome(p.ncols, FRAMES[styleOf(ctx).tableStyle])
}

const tableTsv = (node: TableBlock): string => {
  const cell = (c: readonly Inline[]): string => inlinePlain(c).replace(/[\t\n\r]+/g, ' ')
  return [node.header.map(cell).join('\t'), ...node.rows.map(r => r.map(cell).join('\t'))].join('\n')
}

const tableArt = (node: TableBlock): string => {
  const f = FRAMES.box
  const ncols = Math.max(node.header.length, node.align.length, ...node.rows.map(r => r.length), 1)
  const plain = (cells: readonly (readonly Inline[])[]): Seg[][] =>
    Array.from({ length: ncols }, (_, c) => {
      const t = cells[c] ? inlinePlain(cells[c]!).replace(/\s*\n\s*/g, ' ') : ''
      return t === '' ? [] : [{ t }]
    })
  const head = plain(node.header)
  const rows = node.rows.map(plain)
  const naturals: number[] = []
  const mins: number[] = []
  for (let c = 0; c < ncols; c++) {
    let nat = 1
    let word = 1
    for (const segs of [head[c]!, ...rows.map(r => r[c]!)]) {
      nat = Math.max(nat, segsWidth(segs))
      word = Math.max(word, segsLongestWord(segs), widestChar(segsPlain(segs)))
    }
    naturals.push(nat)
    mins.push(Math.min(nat, word))
  }
  const widths = fitWidths(naturals, mins, ART_COLUMNS - chrome(ncols, f)) ?? mins
  const rule = (r: Rule): string => r[1] + widths.map(w => repeat(r[0], w + 2)).join(r[2]) + r[3]
  const lines = (cells: readonly Seg[][]): string[] => {
    const cols = cells.map((cell, c) => wrapSegs(cell, widths[c]!))
    const height = Math.max(1, ...cols.map(l => l.length))
    const out: string[] = []
    for (let k = 0; k < height; k++) {
      let line = f.l
      for (let c = 0; c < ncols; c++) {
        const text = segsPlain(cols[c]![k] ?? [])
        const [l, r] = padSplit(widths[c]! - strWidth(text), node.align[c] ?? null)
        line += ' ' + spaces(l) + text + spaces(r) + ' ' + (c === ncols - 1 ? f.r : f.m)
      }
      out.push(line)
    }
    return out
  }
  const multi = rows.some(r => r.some((cell, c) => segsWidth(cell) > widths[c]!))
  const out: string[] = [rule(f.top!), ...lines(head), rule(f.head!)]
  rows.forEach((row, i) => {
    if (multi && i > 0) out.push(rule(f.row!))
    out.push(...lines(row))
  })
  out.push(rule(f.bottom!))
  return '```\n' + out.join('\n') + '\n```'
}

export const renderTable = (node: TableBlock, ctx: RenderCtx, path: string): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const tk = ctx.theme.tokens
  const f = FRAMES[styleOf(ctx).tableStyle]
  const p = prepare(node, ctx)
  const avail = ctx.columns - chrome(p.ncols, f)
  const wide = measure(p, MIN_WORD_CAP)
  const widths = fitWidths(wide.naturals, wide.mins, avail) ?? ((): number[] | null => {
    const narrow = measure(p, FALLBACK_WORD_CAP)
    return fitWidths(narrow.naturals, narrow.mins, avail)
  })()
  const key = `${ctx.messageId}:table:${path}`

  const copyRow = false ? (
    <Box flexDirection="row" columnGap={2}>
      <Button key={`${key}:md`} dimColor label="⧉ md" onPress={() => ctx.onCopy(tableMarkdown(node))} />
      <Button key={`${key}:tsv`} dimColor label="⧉ tsv" onPress={() => ctx.onCopy(tableTsv(node))} />
      <Button key={`${key}:art`} dimColor label="⧉ art" onPress={() => ctx.onCopy(tableArt(node))} />
    </Box>
  ) : null
  const linkLines =
    p.links.length === 0 ? null : (
      <Box flexDirection="column">
        {p.links.map((href, i) => (
          <Text {...mutedProps(ctx)}>
            [{i + 1}] {href}
          </Text>
        ))}
      </Box>
    )

  let nodes = 0
  let chars = 0
  const rowsOut: RenderNode[] = []
  let shown = 0

  if (widths === null) {
    const headLabels = p.header
    const labelNodes = headLabels.map(h => segNodes(h, ctx))
    for (const row of p.rows) {
      const lines: RenderNode[] = []
      let cost = 3
      let cc = 0
      row.forEach((cell, c) => {
        if (cell.length === 0 && headLabels[c]!.length === 0) return
        const body = segNodes(cell, ctx)
        cost += 3 + labelNodes[c]!.length + body.length
        cc += segsWidth(cell) + segsWidth(headLabels[c]!) + 2
        lines.push(
          <Text>
            {labelNodes[c]}
            {': '}
            {body}
          </Text>,
        )
      })
      if (nodes + cost > NODE_BUDGET || chars + cc > CHAR_BUDGET) break
      nodes += cost
      chars += cc
      shown++
      rowsOut.push(
        <Box flexDirection="column" borderStyle="round" paddingX={1} {...borderProps(ctx, tk.border)}>
          {lines}
        </Box>,
      )
    }
  } else {
    const border = (s: string): RenderNode => <Text {...tint(ctx, tk.border)}>{s}</Text>
    const rule = (r: Rule): RenderNode => border(r[1] + widths.map(w => repeat(r[0], w + 2 * f.pad)).join(r[2]) + r[3])
    const wrapped = (cells: readonly Seg[][]): Seg[][][] => cells.map((cell, c) => wrapSegs(cell, widths[c]!))
    const multi = p.rows.some(r => r.some((cell, c) => segsWidth(cell) > widths[c]!))
    const padding = spaces(f.pad)
    const buildLines = (cells: readonly Seg[][]): RenderNode[] => {
      const cols = wrapped(cells)
      const height = Math.max(1, ...cols.map(l => l.length))
      const out: RenderNode[] = []
      for (let k = 0; k < height; k++) {
        const kids: RenderNode[] = []
        const push = (s: string): void => {
          if (s === '') return
          const last = kids[kids.length - 1]
          if (typeof last === 'string') kids[kids.length - 1] = last + s
          else kids.push(s)
        }
        const edge = (s: string): void => {
          if (s !== '') kids.push(border(s))
        }
        edge(f.l)
        for (let c = 0; c < p.ncols; c++) {
          const line = cols[c]![k] ?? []
          const [l, r] = padSplit(widths[c]! - segsWidth(line), node.align[c] ?? null)
          push(padding + spaces(l))
          for (const n of segNodes(line, ctx)) {
            if (typeof n === 'string') push(n)
            else kids.push(n)
          }
          push(spaces(r) + padding)
          edge(c === p.ncols - 1 ? f.r : f.m)
        }
        out.push(<Text wrap="truncate-end">{kids}</Text>)
      }
      return out
    }
    const chunks: RenderNode[] = []
    if (f.top) chunks.push(rule(f.top))
    const head = buildLines(p.header)
    const tableWidth = sum(widths) + chrome(p.ncols, f)
    const isFill = styleOf(ctx).tableStyle === 'fill'
    if (isFill) chunks.push(<Box flexDirection="column" width={tableWidth} {...fillOf(ctx, 0.13)}>{head}</Box>)
    else chunks.push(...head)
    if (f.head) chunks.push(rule(f.head))
    nodes += head.length * (2 + 3 * p.ncols) + sum(p.header.map(c => c.length)) + 2
    for (let i = 0; i < p.rows.length; i++) {
      const row = p.rows[i]!
      const lines = buildLines(row)
      const rowChars = sum(widths) + chrome(p.ncols, f)
      const rowCost = lines.length * (2 + 3 * p.ncols) + sum(row.map(c => c.length)) + (multi ? 1 : 0)
      if (nodes + rowCost > NODE_BUDGET || chars + rowChars * lines.length > CHAR_BUDGET) break
      nodes += rowCost
      chars += rowChars * lines.length
      if (f.row && i > 0 && (multi || f.rowAlways)) chunks.push(rule(f.row))
      if (isFill && i % 2 === 1) chunks.push(<Box flexDirection="column" width={tableWidth} {...fillOf(ctx, 0.07)}>{lines}</Box>)
      else chunks.push(...lines)
      shown++
    }
    if (f.bottom) chunks.push(rule(f.bottom))
    rowsOut.push(...chunks)
  }

  const hidden = p.rows.length - shown
  return (
    <Box flexDirection="column">
      <Box flexDirection="column">{rowsOut}</Box>
      {hidden > 0 ? <Text {...mutedProps(ctx)}>… {hidden} more rows not drawn{copyRow ? ' (copy md / tsv has all)' : ''}</Text> : null}
      {linkLines}
      {copyRow}
    </Box>
  )
}
