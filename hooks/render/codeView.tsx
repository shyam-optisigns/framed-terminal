import type { RenderNode } from 'claude-code'
import type { RenderCtx } from '../contracts'
import { bgTint } from '../theme/color'
import type { ColorDepth } from '../theme/color'
import { canonicalLang, tokenize } from './highlight'
import type { Token, TokenKind } from './highlight'
import { mutedProps, tint } from './style'

type RunProps = { color?: string; bold?: boolean; italic?: boolean; dimColor?: boolean }

export const kindProps = (ctx: RenderCtx, kind: TokenKind): RunProps => {
  const t = ctx.theme.tokens
  if (ctx.theme.isMono) {
    if (kind === 'keyword' || kind === 'command') return { bold: true }
    if (kind === 'comment') return { dimColor: true, italic: true }
    return {}
  }
  switch (kind) {
    case 'keyword':
      return { color: t.accent }
    case 'string':
      return { color: t.success }
    case 'number':
      return { color: t.number }
    case 'comment':
      return { color: t.muted, italic: true }
    case 'function':
      return { color: t.heading }
    case 'type':
      return { color: t.info }
    case 'operator':
      return { color: t.muted }
    case 'variable':
      return { color: t.warning }
    case 'property':
      return { color: t.tableHeader }
    case 'tag':
      return { color: t.danger }
    case 'attr':
      return { color: t.tip }
    case 'meta':
      return { color: t.important }
    case 'command':
      return { color: t.accent, bold: true }
    case 'flag':
      return { color: t.muted }
    default:
      return {}
  }
}

const sig = (p: RunProps): string => `${p.color ?? ''}|${p.bold ? 1 : 0}|${p.italic ? 1 : 0}|${p.dimColor ? 1 : 0}`

export const runs = (tokens: Token[], ctx: RenderCtx): RenderNode[] => {
  const { Text } = ctx.el
  const groups: { props: RunProps; text: string }[] = []
  for (const tok of tokens) {
    const props = kindProps(ctx, tok.kind)
    const last = groups[groups.length - 1]
    if (last && sig(last.props) === sig(props)) last.text += tok.text
    else groups.push({ props, text: tok.text })
  }
  return groups.map(g => (sig(g.props) === '|0|0|0' ? (g.text as unknown as RenderNode) : <Text {...g.props}>{g.text}</Text>))
}

const rowProps = (ctx: RenderCtx): { color?: string } => tint(ctx, ctx.theme.tokens.text)

const pad = (n: number | undefined, w: number): string => (n === undefined ? ' '.repeat(w) : String(n).padStart(w))

export const codeRows = (lines: string[], lang: string | null | undefined, ctx: RenderCtx, gutterWidth: number): RenderNode[] => {
  const { Text } = ctx.el
  const tokens = tokenize(lines.join('\n'), lang)
  return lines.map((line, i) => (
    <Text {...rowProps(ctx)}>
      {gutterWidth > 0 ? <Text {...mutedProps(ctx)}>{`${String(i + 1).padStart(gutterWidth)} `}</Text> : null}
      {line === '' ? ' ' : runs(tokens[i] ?? [], ctx)}
    </Text>
  ))
}

export type DiffRowKind = 'hunk' | 'meta' | 'note' | 'add' | 'del' | 'ctx'

export type DiffRow = { kind: DiffRowKind; text: string; oldNo?: number; newNo?: number }

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/
const FILE_META = /^(diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode|Binary files)/

export const parseDiff = (lines: string[]): DiffRow[] => {
  const hasHunk = lines.some(l => HUNK.test(l))
  const rows: DiffRow[] = []
  let inHunk = false
  let oldNo = 0
  let newNo = 0
  for (const line of lines) {
    const h = HUNK.exec(line)
    if (h) {
      inHunk = true
      oldNo = Number(h[1])
      newNo = Number(h[2])
      rows.push({ kind: 'hunk', text: line })
      continue
    }
    if (line.startsWith('diff ')) {
      inHunk = false
      rows.push({ kind: 'meta', text: line })
      continue
    }
    if (!inHunk && FILE_META.test(line)) {
      rows.push({ kind: 'meta', text: line })
      continue
    }
    if (hasHunk && !inHunk) {
      rows.push({ kind: 'meta', text: line })
      continue
    }
    const c = line[0]
    const body = line.slice(1)
    if (c === '+') rows.push({ kind: 'add', text: body, ...(hasHunk ? { newNo: newNo++ } : {}) })
    else if (c === '-') rows.push({ kind: 'del', text: body, ...(hasHunk ? { oldNo: oldNo++ } : {}) })
    else if (c === '\\') rows.push({ kind: 'note', text: line })
    else {
      const text = c === ' ' ? body : line
      rows.push({ kind: 'ctx', text, ...(hasHunk ? { oldNo: oldNo++, newNo: newNo++ } : {}) })
    }
  }
  return rows
}

export const addRows = (lines: string[]): DiffRow[] => lines.map((text, i) => ({ kind: 'add' as const, text, newNo: i + 1 }))

const depthOf = (ctx: RenderCtx): ColorDepth => (ctx.theme as { depth?: ColorDepth }).depth ?? 'truecolor'

const isBody = (r: DiffRow): boolean => r.kind === 'add' || r.kind === 'del' || r.kind === 'ctx'

const tokenRows = (rows: DiffRow[], lang: string | null | undefined): Map<DiffRow, Token[]> => {
  const out = new Map<DiffRow, Token[]>()
  let group: DiffRow[] = []
  const flush = (): void => {
    for (const side of [group.filter(r => r.kind !== 'add'), group.filter(r => r.kind !== 'del')]) {
      const toks = tokenize(side.map(r => r.text).join('\n'), lang)
      side.forEach((r, i) => {
        if (!out.has(r)) out.set(r, toks[i] ?? [])
      })
    }
    group = []
  }
  for (const r of rows) {
    if (isBody(r)) group.push(r)
    else flush()
  }
  flush()
  return out
}

export const diffRows = (rows: DiffRow[], lang: string | null | undefined, ctx: RenderCtx): RenderNode[] => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const mono = ctx.theme.isMono
  const depth = depthOf(ctx)
  const tinted = !mono && depth !== '16'
  let maxNo = 0
  let showOld = false
  for (const r of rows) {
    if (r.oldNo !== undefined) showOld = true
    maxNo = Math.max(maxNo, r.oldNo ?? 0, r.newNo ?? 0)
  }
  const w = String(maxNo).length
  const numbered = rows.some(r => r.newNo !== undefined || r.oldNo !== undefined)
  const toks = canonicalLang(lang) === 'plain' ? new Map<DiffRow, Token[]>() : tokenRows(rows, lang)
  const addBg = tinted ? bgTint(t.success, t.background, 0.18, depth) : undefined
  const delBg = tinted ? bgTint(t.danger, t.background, 0.18, depth) : undefined
  return rows.map(r => {
    if (r.kind === 'hunk') return <Text {...(mono ? { bold: true } : { color: t.info })}>{r.text}</Text>
    if (r.kind === 'meta') return <Text bold {...tint(ctx, t.path)}>{r.text}</Text>
    if (r.kind === 'note') return <Text {...mutedProps(ctx)}>{r.text}</Text>
    const gutter = numbered ? `${showOld ? `${pad(r.oldNo, w)} ` : ''}${pad(r.newNo, w)} ` : ''
    const marker = r.kind === 'add' ? '+' : r.kind === 'del' ? '-' : ' '
    const markerColor = r.kind === 'add' ? tint(ctx, t.success) : r.kind === 'del' ? tint(ctx, t.danger) : {}
    const bg = r.kind === 'add' ? addBg : r.kind === 'del' ? delBg : undefined
    const body = r.text === '' ? ' ' : runs(toks.get(r) ?? [{ text: r.text, kind: 'plain' }], ctx)
    return (
      <Text {...rowProps(ctx)} {...(bg ? { backgroundColor: bg } : {})}>
        {gutter === '' ? null : <Text {...mutedProps(ctx)}>{gutter}</Text>}
        <Text bold {...markerColor}>{`${marker} `}</Text>
        {body}
      </Text>
    )
  })
}
