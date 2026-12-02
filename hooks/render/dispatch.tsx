import type { RenderNode } from 'claude-code'
import type { Block, RenderCtx } from '../contracts'
import { renderAlert } from './alert'
import { renderCode } from './code'
import { renderDetails } from './details'
import { renderHeading } from './heading'
import { renderInline } from './inline'
import { renderList } from './list'
import { renderFootnotes, renderHtml, renderMath, renderRule } from './misc'
import { renderQuote } from './quote'
import { isRtlBlock, mirrorTable } from './rtl'
import type { Base } from './style'
import { renderTable } from './table'

const rtlRow = (node: RenderNode, ctx: RenderCtx): RenderNode => {
  const { Box } = ctx.el
  return (
    <Box width={ctx.columns} justifyContent="flex-end">
      {node}
    </Box>
  )
}

export const renderBlock = (block: Block, ctx: RenderCtx, path: string, depth: number, base?: Base): RenderNode => {
  switch (block.type) {
    case 'heading':
      return isRtlBlock(block) ? rtlRow(renderHeading(block, ctx), ctx) : renderHeading(block, ctx)
    case 'paragraph':
      return isRtlBlock(block) ? rtlRow(renderInline(block.children, ctx, base), ctx) : renderInline(block.children, ctx, base)
    case 'code': {
      if (!block.isOpen) return renderCode(block, ctx, path)
      const { Text } = ctx.el
      const lines = block.value === '' ? 0 : block.value.split('\n').length
      const what = block.lang === 'mermaid' ? 'drawing diagram' : `writing ${block.lang ?? 'code'}`
      return <Text {...(ctx.theme.isMono ? { dimColor: true } : { color: ctx.theme.tokens.muted })}>{`◌ ${what}… ${lines} line${lines === 1 ? '' : 's'}`}</Text>
    }
    case 'quote':
      return renderQuote(block, ctx, path, depth)
    case 'alert':
      return renderAlert(block, ctx, path, depth)
    case 'list':
      return renderList(block, ctx, path, depth)
    case 'table':
      return renderTable(isRtlBlock(block) ? mirrorTable(block) : block, ctx, path)
    case 'rule':
      return renderRule(ctx)
    case 'details':
      return renderDetails(block, ctx, path, depth)
    case 'math':
      return renderMath(block, ctx)
    case 'html':
      return renderHtml(block, ctx)
    case 'footnotes':
      return renderFootnotes(block, ctx, path, depth)
  }
}

export const renderChildren = (blocks: readonly Block[], ctx: RenderCtx, path: string, depth: number, base?: Base, tight = false): RenderNode => {
  const { Box } = ctx.el
  return (
    <Box flexDirection="column" {...(tight ? {} : { gap: 1 })}>
      {blocks.map((b, i) => renderBlock(b, ctx, `${path}.${i}`, depth, base))}
    </Box>
  )
}
