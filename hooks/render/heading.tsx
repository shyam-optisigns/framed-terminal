import type { RenderNode } from 'claude-code'
import { styleOf, type Block, type Inline, type RenderCtx } from '../contracts'
import { inlinePlain, renderInline } from './inline'
import { borderProps, tint } from './style'
import { repeat, strWidth } from './width'

type HeadingBlock = Extract<Block, { type: 'heading' }>

const upper = (inl: readonly Inline[]): Inline[] =>
  inl.map((n): Inline => {
    switch (n.type) {
      case 'text':
        return { type: 'text', value: n.value.toUpperCase() }
      case 'strong':
      case 'emphasis':
      case 'delete':
      case 'link':
        return { ...n, children: upper(n.children) }
      default:
        return n
    }
  })

export const renderHeading = (node: HeadingBlock, ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  const tk = ctx.theme.tokens
  const mode = styleOf(ctx).headingStyle
  const label = Math.max(1, Math.min(ctx.columns, strWidth(inlinePlain(node.children))))
  if (mode === 'bold') {
    const color = node.depth <= 2 ? tk.heading : node.depth === 3 ? tk.accent : undefined
    return renderInline(node.children, ctx, { bold: true, ...(color ? { color } : {}) })
  }
  if (mode === 'underline') {
    if (node.depth > 2) return renderInline(node.children, ctx, { bold: true, underline: true, ...(node.depth === 3 ? { color: tk.accent } : {}) })
    return (
      <Box flexDirection="column">
        {renderInline(node.children, ctx, { bold: true, color: node.depth === 1 ? tk.accent : tk.heading })}
        <Text {...tint(ctx, tk.border)}>{repeat(node.depth === 1 ? '═' : '─', label)}</Text>
      </Box>
    )
  }
  if (mode === 'label') {
    if (node.depth <= 2) {
      const rest = Math.max(0, ctx.columns - label - 1)
      return (
        <Box flexDirection="row">
          {renderInline(upper(node.children), ctx, { bold: true, color: tk.heading })}
          <Text {...tint(ctx, tk.border)}>{' ' + repeat('─', rest)}</Text>
        </Box>
      )
    }
    if (node.depth === 3) return renderInline(node.children, ctx, { bold: true, color: tk.text })
    return renderInline(node.children, ctx, { bold: true, color: tk.text })
  }
  if (mode === 'uppercase') {
    if (node.depth === 1) return renderInline(upper(node.children), ctx, { bold: true, color: tk.accent })
    return renderInline(node.children, ctx, { bold: true, ...(node.depth <= 3 ? { color: node.depth === 2 ? tk.heading : tk.accent } : {}) })
  }
  if (node.depth === 1) {
    return (
      <Box borderStyle="round" paddingX={1} alignSelf="flex-start" {...borderProps(ctx, tk.accent)}>
        {renderInline(node.children, ctx, { bold: true, color: tk.accent })}
      </Box>
    )
  }
  if (node.depth === 2) {
    return (
      <Box flexDirection="column">
        {renderInline(node.children, ctx, { bold: true, color: tk.heading })}
        <Text {...tint(ctx, tk.border)}>{repeat('━', label)}</Text>
      </Box>
    )
  }
  if (node.depth === 3) return renderInline(node.children, ctx, { bold: true, color: tk.accent })
  return renderInline(node.children, ctx, { bold: true })
}
