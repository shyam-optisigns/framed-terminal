import type { RenderNode } from 'claude-code'
import { styleOf, type Block, type ListItem, type RenderCtx } from '../contracts'
import { withCopyBeside } from './copy'
import { renderChildren } from './dispatch'
import { listMarkdown } from './md'
import { isRtlBlock } from './rtl'
import { mutedProps, tint, withColumns } from './style'
import { repeat, strWidth } from './width'

type Of<T extends Block['type']> = Extract<Block, { type: T }>

const BULLETS = ['•', '◦', '▪']

export const progressBar = (done: number, total: number, width: number): string => {
  const filled = total === 0 ? 0 : Math.round((done / total) * width)
  return repeat('▰', filled) + repeat('▱', width - filled)
}

const taskMarker = (style: ReturnType<typeof styleOf>['taskStyle'], done: boolean): string => {
  if (style === 'checks') return done ? '[✓]' : '[ ]'
  if (style === 'box') return done ? '✓' : '□'
  return done ? '✓' : '○'
}

export const renderList = (node: Of<'list'>, ctx: RenderCtx, path: string, depth: number): RenderNode => {
  const draw = (c: RenderCtx): RenderNode => drawList(node, c, path, depth)
  const worthCopy = node.items.length >= 4 || node.items.some(item => item.checked !== null || item.children.some(b => b.type === 'code'))
  if (depth > 0 || !worthCopy || true) return draw(ctx)
  return withCopyBeside(ctx, `${ctx.messageId}:list:${path}:copy`, listMarkdown(node), draw)
}

const drawList = (node: Of<'list'>, ctx: RenderCtx, path: string, depth: number): RenderNode => {
  const { Box, Text } = ctx.el
  const tk = ctx.theme.tokens
  const taskStyle = styleOf(ctx).taskStyle
  const tasks = node.items.filter(it => it.checked !== null)
  const done = tasks.filter(it => it.checked === true).length
  const bullet = BULLETS[depth % BULLETS.length]!
  const markerOf = (item: ListItem, i: number): string =>
    item.checked !== null ? taskMarker(taskStyle, item.checked === true) : node.ordered ? `${node.start + i}.` : bullet
  const markers = node.items.map(markerOf)
  const markerWidth = markers.reduce((w, m) => Math.max(w, strWidth(m)), 1)
  const inner = withColumns(ctx, markerWidth + 1)
  const rtl = isRtlBlock(node)
  return (
    <Box flexDirection="column">
      {taskStyle === 'progress' && tasks.length > 0 ? (
        <Text {...mutedProps(ctx)}>
          {done}/{tasks.length} done {progressBar(done, tasks.length, 10)}
        </Text>
      ) : null}
      {node.items.map((item, i) => {
        const isTask = item.checked !== null
        const isDone = item.checked === true
        const markerProps = isTask ? (isDone ? { ...tint(ctx, tk.success), bold: true } : mutedProps(ctx)) : mutedProps(ctx)
        const base = isDone ? (ctx.theme.isMono ? { dim: true } : { color: tk.muted }) : undefined
        return (
          <Box flexDirection="row" {...(rtl ? { justifyContent: 'flex-end' as const } : {})}>
            {rtl ? null : (
              <Box width={markerWidth + 1} flexShrink={0}>
                <Text {...markerProps}>{markers[i]}</Text>
              </Box>
            )}
            <Box flexDirection="column" flexShrink={1}>
              {renderChildren(item.children, inner, `${path}.${i}`, depth + 1, base, true)}
            </Box>
            {rtl ? (
              <Box width={markerWidth + 1} flexShrink={0} justifyContent="flex-end">
                <Text {...markerProps}>{markers[i]}</Text>
              </Box>
            ) : null}
          </Box>
        )
      })}
    </Box>
  )
}
