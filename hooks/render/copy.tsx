import type { RenderNode } from 'claude-code'
import type { RenderCtx } from '../contracts'
import { copyEnabled, withColumns } from './style'

export const COPY_LABEL = '⧉ copy'
export const COPY_GUTTER = COPY_LABEL.length + 1

export const withCopyBeside = (
  ctx: RenderCtx,
  key: string,
  text: string,
  draw: (inner: RenderCtx) => RenderNode,
): RenderNode => {
  if (!copyEnabled(ctx)) return draw(ctx)
  const { Box, Button } = ctx.el
  return (
    <Box flexDirection="row" columnGap={1} alignItems="flex-start">
      <Box flexShrink={1} flexDirection="column">
        {draw(withColumns(ctx, COPY_GUTTER))}
      </Box>
      <Box flexShrink={0}>
        <Button key={key} dimColor label={COPY_LABEL} onPress={() => ctx.onCopy(text)} />
      </Box>
    </Box>
  )
}
