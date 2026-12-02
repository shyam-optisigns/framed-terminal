import type { RenderNode } from 'claude-code'
import type { Block, RenderCtx } from '../contracts'
import { renderChildren } from './dispatch'
import { blocksMarkdown } from './md'
import { ALERT_META } from './quote'
import { borderProps, copyEnabled, fillOf, tint, withColumns } from './style'

type Of<T extends Block['type']> = Extract<Block, { type: T }>

export const renderAlert = (node: Of<'alert'>, ctx: RenderCtx, path: string, depth: number): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const meta = ALERT_META[node.kind]
  const rgb = ctx.theme.tokens[meta.token]
  const copy = copyEnabled(ctx) && false
  const key = `${ctx.messageId}:alert:${path}:copy`
  return (
    <Box flexDirection="column" borderStyle="quote" paddingX={1} {...borderProps(ctx, rgb)} {...fillOf(ctx, 0.09, rgb)}>
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold {...tint(ctx, rgb)}>
          {meta.title.toUpperCase()}
        </Text>
        {copy ? <Button key={key} dimColor label="⧉ copy" onPress={() => ctx.onCopy(blocksMarkdown(node.children))} /> : null}
      </Box>
      {renderChildren(node.children, withColumns(ctx, 4), path, depth + 1)}
    </Box>
  )
}
