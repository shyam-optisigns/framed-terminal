import type { RenderNode } from 'claude-code'

import type { RenderCtx } from '../contracts'
import { burnChipData, type BurnChipInput } from '../dev/burn'
import { changeTotals, type TurnChange } from '../dev/changes'
import { compactNoticeText } from '../dev/compact'
import { mutedProps, tint } from './style'

const shortPath = (file: string, max: number): string => (file.length <= max ? file : `…${file.slice(file.length - max + 1)}`)

const MAX_ROWS = 8
const MAX_HUNK_FILES = 3

export const burnChip = (input: BurnChipInput, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const d = burnChipData(input)
  return d.warning ? <Text bold {...tint(ctx, t.warning)}>{d.text}</Text> : <Text {...mutedProps(ctx)}>{d.text}</Text>
}

export type ChangesActions = { expanded: boolean; onToggle: () => void; onCopyPaths: () => void }

export const changesCard = (changes: readonly TurnChange[], ctx: RenderCtx, actions: ChangesActions): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const t = ctx.theme.tokens
  const totals = changeTotals(changes)
  const maxChange = Math.max(1, ...changes.map(c => c.added + c.removed))
  const shown = changes.slice(0, MAX_ROWS)
  const rows: RenderNode[] = shown.map(c => {
    const share = Math.max(c.added + c.removed === 0 ? 0 : 1, Math.round(((c.added + c.removed) / maxChange) * 4))
    if (c.shell && c.added + c.removed === 0) {
      return (
        <Box flexDirection="row">
          <Text {...tint(ctx, t.warning)}>{'via shell'.padStart(11, ' ')} </Text>
          <Text {...mutedProps(ctx)}>{'    '} </Text>
          <Text>{shortPath(c.file, Math.max(10, ctx.columns - 22))}</Text>
        </Box>
      )
    }
    return (
      <Box flexDirection="row">
        <Text {...tint(ctx, t.success)}>{`+${c.added}`.padStart(5, ' ')}</Text>
        <Text {...tint(ctx, t.danger)}>{`−${c.removed}`.padStart(5, ' ')} </Text>
        <Text {...tint(ctx, t.accent)}>{'▮'.repeat(share)}</Text>
        <Text {...mutedProps(ctx)}>{'▯'.repeat(4 - share)} </Text>
        <Text>{shortPath(c.file, Math.max(10, ctx.columns - 22))}</Text>
        {c.shell ? <Text {...tint(ctx, t.warning)}> sh</Text> : ''}
      </Box>
    )
  })
  const body: RenderNode[] = [
    <Box flexDirection="row" columnGap={2}>
      <Button key="changes-toggle" plain label={`${actions.expanded ? '▾' : '▸'} Changes this turn · ${totals.files} file${totals.files === 1 ? '' : 's'} · +${totals.added} −${totals.removed}`} hover={{ underline: true }} onPress={actions.onToggle} />
      <Button key="changes-copy" plain label="copy paths" hover={{ underline: true }} onPress={actions.onCopyPaths} />
    </Box>,
    ...rows,
  ]
  if (changes.length > shown.length) body.push(<Text {...mutedProps(ctx)}>… {changes.length - shown.length} more</Text>)
  if (actions.expanded) {
    for (const c of changes.filter(x => x.hunks.length > 0).slice(0, MAX_HUNK_FILES)) {
      body.push(<Text {...mutedProps(ctx)}>{shortPath(c.file, Math.max(10, ctx.columns - 4))}</Text>)
      for (const line of c.hunks.slice(0, 6)) {
        const text = line.length > ctx.columns - 4 ? `${line.slice(0, Math.max(1, ctx.columns - 5))}…` : line
        body.push(<Text {...tint(ctx, line.startsWith('+') ? t.success : t.danger)}>{`  ${text}`}</Text>)
      }
    }
  }
  return (
    <Box flexDirection="column">
      {body}
    </Box>
  )
}

export const compactNotice = (trigger: string, kept: { files: number; failingTests: number }, ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  const text = compactNoticeText(trigger, kept)
  const rule = '─'.repeat(Math.max(0, ctx.columns - Array.from(text).length - 3))
  return (
    <Box flexDirection="row">
      <Text {...mutedProps(ctx)}>{text} {rule}</Text>
    </Box>
  )
}
