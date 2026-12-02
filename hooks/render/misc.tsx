import type { RenderNode } from 'claude-code'
import type { Block, Inline, RenderCtx } from '../contracts'
import { texIsComplete, texToUnicode } from '../parse/tex'
import { styleOf } from '../contracts'
import { mutedBase, mutedProps, superscript, type NoteCtx } from './style'
import { renderChildren } from './dispatch'
import { repeat } from './width'

type Of<T extends Block['type']> = Extract<Block, { type: T }>

export const renderRule = (ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  return <Text {...mutedProps(ctx)}>{repeat('─', ctx.columns)}</Text>
}

export const renderMath = (node: Of<'math'>, ctx: RenderCtx): RenderNode => {
  const { Box, Text, Code, Button } = ctx.el
  const unicode = texToUnicode(node.value.trim())
  const copy = styleOf(ctx).copyButtons ? (
    <Button key={`${ctx.messageId}:math:${node.value.length}:copy`} dimColor label="⧉ copy tex" onPress={() => ctx.onCopy(node.value)} />
  ) : null
  if (!texIsComplete(unicode) || unicode.trim() === '') {
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text {...mutedProps(ctx)}>math</Text>
          {copy}
        </Box>
        <Code language="latex" source={node.value} />
      </Box>
    )
  }
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" justifyContent="space-between">
        <Text {...mutedProps(ctx)}>math</Text>
        {copy}
      </Box>
      <Box flexDirection="column" alignItems="center" width={ctx.columns}>
        {unicode.split('\n').map(line => (
          <Text italic>{line}</Text>
        ))}
      </Box>
    </Box>
  )
}

export const renderHtml = (node: Of<'html'>, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  if (/^\s*<br\s*\/?>\s*$/i.test(node.value)) return <Text> </Text>
  return <Text {...mutedProps(ctx)}>{node.value}</Text>
}

export const renderFootnotes = (node: Of<'footnotes'>, ctx: RenderCtx, path: string, depth: number): RenderNode => {
  const { Box, Text } = ctx.el
  const notes = (ctx as NoteCtx).notes
  const numberOf = (label: string, i: number): number => notes?.get(label) ?? i + 1
  const items = node.items.map((item, i) => ({ item, n: numberOf(item.label, i) })).sort((a, b) => a.n - b.n)
  const markerWidth = items.reduce((w, it) => Math.max(w, superscript(it.n).length), 0) + 1
  const inner = { ...ctx, columns: Math.max(1, ctx.columns - markerWidth) }
  return (
    <Box flexDirection="column">
      <Text {...mutedProps(ctx)}>{repeat('─', Math.min(ctx.columns, 16))}</Text>
      {items.map(({ item, n }, i) => (
        <Box flexDirection="row">
          <Box width={markerWidth} flexShrink={0}>
            <Text {...mutedProps(ctx)}>{superscript(n)}</Text>
          </Box>
          <Box flexDirection="column" flexShrink={1}>
            {renderChildren(item.children, inner, `${path}.${i}`, depth + 1, mutedBase(ctx), true)}
          </Box>
        </Box>
      ))}
    </Box>
  )
}

const refsOf = (inl: readonly Inline[], out: string[]): void => {
  for (const n of inl) {
    if (n.type === 'footnoteRef') out.push(n.label)
    else if ('children' in n) refsOf(n.children, out)
  }
}

const scan = (blocks: readonly Block[], refs: string[], defs: string[]): void => {
  for (const b of blocks) {
    switch (b.type) {
      case 'heading':
      case 'paragraph':
        refsOf(b.children, refs)
        break
      case 'table':
        for (const c of b.header) refsOf(c, refs)
        for (const r of b.rows) for (const c of r) refsOf(c, refs)
        break
      case 'quote':
      case 'alert':
      case 'details':
        scan(b.children, refs, defs)
        break
      case 'list':
        for (const it of b.items) scan(it.children, refs, defs)
        break
      case 'footnotes':
        for (const it of b.items) {
          defs.push(it.label)
          scan(it.children, refs, defs)
        }
        break
    }
  }
}

export const collectNotes = (blocks: readonly Block[]): ReadonlyMap<string, number> | undefined => {
  const refs: string[] = []
  const defs: string[] = []
  scan(blocks, refs, defs)
  if (defs.length === 0) return undefined
  const defined = new Set(defs)
  const order = new Map<string, number>()
  for (const label of refs) if (defined.has(label) && !order.has(label)) order.set(label, order.size + 1)
  for (const label of defs) if (!order.has(label)) order.set(label, order.size + 1)
  return order
}
