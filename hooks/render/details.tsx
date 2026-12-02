import type { RenderNode } from 'claude-code'
import { styleOf, type Block, type RenderCtx } from '../contracts'
import { renderChildren } from './dispatch'
import { withColumns } from './style'

type Of<T extends Block['type']> = Extract<Block, { type: T }>

export const detailsKey = (ctx: RenderCtx, path: string): string => `${ctx.messageId}:details:${path}`

export const renderDetails = (node: Of<'details'>, ctx: RenderCtx, path: string, depth: number): RenderNode => {
  const { Box, Button, Text } = ctx.el
  const key = detailsKey(ctx, path)
  const pressable = styleOf(ctx).copyButtons
  const open = !pressable || ctx.folded.has(key)
  return (
    <Box flexDirection="column">
      {pressable ? (
        <Button key={`${key}:toggle`} plain label={`${open ? '▾' : '▸'} ${node.summary}`} onPress={() => ctx.onToggleFold(key)} />
      ) : (
        <Text bold>{node.summary}</Text>
      )}
      {open ? (
        <Box flexDirection="column" paddingLeft={2}>
          {renderChildren(node.children, withColumns(ctx, 2), path, depth + 1)}
        </Box>
      ) : null}
    </Box>
  )
}
