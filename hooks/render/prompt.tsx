import type { RenderNode } from 'claude-code'

import type { RenderCtx } from '../contracts'
import { mutedProps, tint } from './style'

export type PromptStyle = 'band' | 'bubble' | 'bar' | 'chevron' | 'off'

export const isRtlText = (text: string): boolean => {
  let rtl = 0
  let ltr = 0
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0
    if ((c >= 0x0590 && c <= 0x08ff) || (c >= 0xfb1d && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff)) rtl++
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || (c >= 0xc0 && c <= 0x24f) || (c >= 0x370 && c <= 0x58f) || (c >= 0x900 && c <= 0x1fff)) ltr++
  }
  return rtl > ltr
}

export const clockSuffix = (time: string | undefined, ctx: RenderCtx): RenderNode | '' => {
  if (!time) return ''
  const { Text } = ctx.el
  return (
    <Text>
      <Text {...mutedProps(ctx)}> · </Text>
      <Text {...tint(ctx, ctx.theme.tokens.number)}>{time}</Text>
    </Text>
  )
}

export const turnFooterWithClock = (word: string, durationText: string, summary: string, time: string | undefined, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  return (
    <Text>
      <Text {...tint(ctx, t.accent)}>✻ </Text>
      <Text {...mutedProps(ctx)}>{word} for </Text>
      <Text {...tint(ctx, t.number)}>{durationText}</Text>
      {clockSuffix(time, ctx)}
      {summary ? <Text {...mutedProps(ctx)}> · {summary}</Text> : ''}
    </Text>
  )
}

const mixHex = (a: string, b: string, p: number): string | undefined => {
  const rgb = (x: string) => (/^#[0-9a-f]{6}$/i.test(x) ? [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16)) : null)
  const A = rgb(a)
  const B = rgb(b)
  if (!A || !B) return undefined
  return '#' + A.map((v, i) => Math.round(v * (1 - p) + B[i]! * p).toString(16).padStart(2, '0')).join('')
}

const promptBand = (text: string, ctx: RenderCtx, time?: string): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const lines = text.replace(/\s+$/, '').split('\n')
  const fill = ctx.theme.isMono ? undefined : mixHex(t.background, t.accent, ctx.theme.isDark ? 0.26 : 0.16)
  return (
    <Box flexDirection="column" marginTop={2}>
      <Box flexDirection="column" width="100%" paddingY={1} {...(fill ? { backgroundColor: fill } : {})}>
        {lines.map(line => (
          <Box flexDirection="row" width="100%" paddingX={2}>
            <Text bold {...tint(ctx, ctx.theme.isDark ? '#ece8e1' : '#2c2824')}>{line === '' ? ' ' : line}</Text>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

export const promptBubble = (text: string, style: PromptStyle, ctx: RenderCtx, time?: string): RenderNode => {
  if (style === 'band') return promptBand(text, ctx, time)
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const rtl = isRtlText(text)
  const chevron = style === 'chevron'
  const color = tint(ctx, t.heading)
  const lines = text.replace(/\s+$/, '').split('\n')
  const body = (
    <Box flexDirection="column" {...(rtl ? { alignItems: 'flex-end' as const } : {})}>
      {lines.map(line => (
        <Text {...color}>{line === '' ? ' ' : line}</Text>
      ))}
    </Box>
  )
  const stamp = time ? <Text {...mutedProps(ctx)}>{rtl ? ` ${time}` : `${time} `}</Text> : null
  const content = stamp === null ? body : <Box flexDirection="row">{rtl ? body : stamp}{rtl ? stamp : body}</Box>
  if (style === 'bubble' || style === 'off') {
    return (
      <Box borderStyle="round" paddingX={1} alignSelf={rtl ? 'flex-end' : 'flex-start'} {...(ctx.theme.isMono ? {} : { borderColor: t.accent })}>
        {content}
      </Box>
    )
  }
  const glyph = style === 'bar' ? (rtl ? ' ▐' : '▌ ') : rtl ? ' ‹' : '› '
  const mark = <Text bold {...tint(ctx, t.accent)}>{glyph}</Text>
  return (
    <Box flexDirection="row" {...(rtl ? { justifyContent: 'flex-end' as const } : {})}>
      {rtl ? content : mark}
      {rtl ? mark : content}
    </Box>
  )
}
