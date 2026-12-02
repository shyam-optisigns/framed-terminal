import type { RenderNode } from 'claude-code'
import type { Block, DiagramResult, RenderCtx } from '../contracts'
import { renderBlock } from './dispatch'
import { diagramWidth, isDiagramLang, renderDiagram, safeDraw } from './diagram'
import { budgetBlocks, budgetLabel, DEFAULT_BUDGET } from './guard'
import { collectNotes } from './misc'
import { isRtlBlock, mirrorTable } from './rtl'
import { renderChildren } from './dispatch'
import { inlinePlain } from './inline'
import { borderProps, mutedBase, mutedProps, tint, withColumns } from './style'
import { tableNaturalWidth, renderTable, BUTTONS_WIDTH } from './table'

export { renderBlock, renderChildren } from './dispatch'
export { parseRemote, refHref, type RepoRefs } from './refs'
export { renderInline, flattenInline, inlinePlain, inlineMarkdown, tokenizePlain } from './inline'
export { isDiagramLang } from './diagram'
export { strWidth, charWidth, padTo } from './width'
export { fitWidths } from './table'
export { blockMarkdown, blocksMarkdown, listMarkdown, tableMarkdown } from './md'
export { collectNotes } from './misc'
export { budgetBlocks, budgetLabel, guardText, DEFAULT_BUDGET } from './guard'
export { jsonOutputCard } from './json'
export { guessLang } from './highlight'
export { isRtlBlock, isRtlText } from './rtl'

export const SIDE_GAP = 3

type Item = { block: Block; index: number; width: number; drawn?: DiagramResult }

const sidebySide = (b: Block): boolean => b.type === 'table' || (b.type === 'code' && isDiagramLang(b.lang) && !b.isOpen)

const measureItem = (block: Block, index: number, ctx: RenderCtx): Item => {
  if (block.type === 'table') return { block, index, width: Math.max(tableNaturalWidth(block, ctx), BUTTONS_WIDTH) }
  if (block.type === 'code') {
    const drawn = safeDraw(ctx, block.lang ?? 'mermaid', block.value)
    return { block, index, width: Math.max(diagramWidth(drawn), 30), drawn }
  }
  return { block, index, width: ctx.columns + 1 }
}

const renderItem = (item: Item, ctx: RenderCtx): RenderNode => {
  const path = String(item.index)
  if (item.block.type === 'table') return renderTable(isRtlBlock(item.block) ? mirrorTable(item.block) : item.block, ctx, path)
  if (item.block.type === 'code') return renderDiagram(item.block, ctx, path, item.drawn)
  return renderBlock(item.block, ctx, path, 0)
}

export const copyReplyButton = (ctx: RenderCtx, markdown: string): RenderNode => {
  const { Button } = ctx.el
  return <Button key={`${ctx.messageId}:copy-reply`} dimColor label="⧉ copy reply" onPress={() => ctx.onCopy(markdown)} />
}

export const GUTTER_WIDTH = 2

export const replyGutter = (isFirstOfReply: boolean, ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  return (
    <Box width={GUTTER_WIDTH} flexShrink={0}>
      {isFirstOfReply ? <Text {...mutedProps(ctx)}>●</Text> : null}
    </Box>
  )
}

const isSectionHead = (b: Block): boolean => b.type === 'heading' && b.depth <= 2

const renderSections = (blocks: readonly Block[], ctx: RenderCtx): RenderNode => {
  if (ctx.theme.isMono || !blocks.some(isSectionHead)) return renderBlocks(blocks, ctx)
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const lead: Block[] = []
  const sections: { head: Block; body: Block[] }[] = []
  for (const b of blocks) {
    if (isSectionHead(b)) sections.push({ head: b, body: [] })
    else if (sections.length === 0) lead.push(b)
    else sections[sections.length - 1]!.body.push(b)
  }
  const inner = withColumns(ctx, 4)
  return (
    <Box flexDirection="column">
      {lead.length > 0 ? renderBlocks(lead, ctx) : null}
      {sections.map((s, i) => {
        const title = s.head.type === 'heading' ? inlinePlain(s.head.children).toUpperCase() : ''
        return (
          <Box flexDirection="column" borderStyle="round" borderColor={t.border} paddingX={1} marginTop={1}>
            <Text bold color={t.accent}>{title}</Text>
            {s.body.length > 0 ? <Box flexDirection="column" marginTop={1}>{renderBlocks(s.body, { ...inner, messageId: `${ctx.messageId}:s${i}` })}</Box> : null}
          </Box>
        )
      })}
    </Box>
  )
}

export const renderReply = (blocks: readonly Block[], ctx: RenderCtx, opts: { isFirstOfReply: boolean }): RenderNode => {
  const { Box } = ctx.el
  return (
    <Box flexDirection="row" marginTop={opts.isFirstOfReply ? 2 : 0}>
      {replyGutter(opts.isFirstOfReply, ctx)}
      <Box flexDirection="column" flexShrink={1}>
        {renderBlocks(blocks, withColumns(ctx, GUTTER_WIDTH))}
      </Box>
    </Box>
  )
}

export const copyReplyRule = (blocks: readonly Block[], text: string): string | null =>
  blocks.length > 1 && text.trim() !== '' ? text : null

export const isNarration = (blocks: readonly Block[]): boolean => blocks.length === 1 && blocks[0]!.type === 'paragraph'

const EXPAND_FACTOR = 3

const budgetKey = (ctx: RenderCtx): string => `${ctx.messageId}:budget`

const budgeted = (all: readonly Block[], ctx: RenderCtx): { blocks: readonly Block[]; footer: RenderNode | null } => {
  const first = budgetBlocks(all, DEFAULT_BUDGET)
  if (first.hiddenBlocks === 0 && !first.clipped) return { blocks: all, footer: null }
  const { Box, Text, Button } = ctx.el
  const key = budgetKey(ctx)
  const expanded = ctx.folded.has(key)
  const used = expanded
    ? budgetBlocks(all, { maxChars: DEFAULT_BUDGET.maxChars * EXPAND_FACTOR, maxNodes: DEFAULT_BUDGET.maxNodes * EXPAND_FACTOR })
    : first
  const footer = (
    <Box flexDirection="row" columnGap={2}>
      {used.hiddenBlocks > 0 && !expanded ? <Button key={key} dimColor label={budgetLabel(used.hiddenBlocks, used.hiddenChars)} onPress={() => ctx.onToggleFold(key)} /> : null}
      {used.hiddenBlocks > 0 && expanded ? (
        <Text {...mutedProps(ctx)}>{`… ${used.hiddenBlocks} more blocks not drawn (too large) · ⧉ copy reply has everything`}</Text>
      ) : null}
      {expanded ? <Button key={key} dimColor label="show less" onPress={() => ctx.onToggleFold(key)} /> : null}
      {used.hiddenBlocks === 0 && !expanded && used.clipped ? <Text {...mutedProps(ctx)}>… long content clipped</Text> : null}
    </Box>
  )
  return { blocks: used.blocks, footer }
}

export const renderSummary = (all: readonly Block[], ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  const { blocks, footer } = budgeted(all, ctx)
  const inner = withColumns(ctx, 3)
  return (
    <Box flexDirection="column" paddingLeft={GUTTER_WIDTH}>
      {renderChildren(blocks, inner, 'summary', 1, mutedBase(ctx))}
      {footer}
    </Box>
  )
}

export const renderBlocks = (all: readonly Block[], base: RenderCtx): RenderNode => {
  const { Box } = base.el
  const { blocks, footer } = budgeted(all, base)
  const notes = collectNotes(blocks)
  const ctx: RenderCtx = notes ? { ...base, notes } as RenderCtx : base
  const out: RenderNode[] = []
  const starts: number[] = []
  let i = 0
  while (i < blocks.length) {
    const block = blocks[i]!
    if (!sidebySide(block)) {
      starts.push(i)
      out.push(renderBlock(block, ctx, String(i), 0))
      i++
      continue
    }
    let j = i
    while (j < blocks.length && sidebySide(blocks[j]!)) j++
    if (j - i === 1) {
      starts.push(i)
      out.push(renderItem({ block, index: i, width: 0 }, ctx))
      i = j
      continue
    }
    const items: Item[] = []
    for (let k = i; k < j; k++) items.push(measureItem(blocks[k]!, k, ctx))
    let row: Item[] = []
    let used = 0
    const flush = (): void => {
      if (row.length > 0) starts.push(row[0]!.index)
      if (row.length === 1) out.push(renderItem(row[0]!, ctx))
      else if (row.length > 1) {
        out.push(
          <Box flexDirection="row" flexWrap="wrap" columnGap={SIDE_GAP} alignItems="flex-start">
            {row.map(it => (
              <Box flexDirection="column">{renderItem(it, { ...ctx, columns: Math.min(ctx.columns, it.width) })}</Box>
            ))}
          </Box>,
        )
      }
      row = []
      used = 0
    }
    for (const it of items) {
      const add = (row.length > 0 ? SIDE_GAP : 0) + it.width
      if (row.length > 0 && used + add > ctx.columns) flush()
      row.push(it)
      used += (row.length > 1 ? SIDE_GAP : 0) + it.width
    }
    flush()
    i = j
  }
  const isHead = (b: Block | undefined, max: number): boolean => b !== undefined && b.type === 'heading' && b.depth <= max
  const gapBefore = (k: number): number => {
    if (k === 0) return 0
    const b = blocks[starts[k]!]
    const prev = blocks[starts[k]! - 1]
    if (isHead(b, 2)) return 3
    if (isHead(prev, 6)) return 0
    if (prev && prev.type === 'paragraph' && b && b.type !== 'paragraph' && b.type !== 'heading' && inlinePlain(prev.children).trimEnd().endsWith(':')) return 0
    return 1
  }
  return (
    <Box flexDirection="column">
      {out.map((node, k) => (
        <Box flexDirection="column" marginTop={gapBefore(k)}>
          {node}
        </Box>
      ))}
      {footer ? <Box marginTop={1}>{footer}</Box> : null}
    </Box>
  )
}
