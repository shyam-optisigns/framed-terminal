import type { RenderNode } from 'claude-code'

import type { RenderCtx } from '../contracts'
import type { AgentSummary } from '../dev/agents'
import { agentsChip } from './agents'
import type { BranchStatus, Danger, HttpResponse, StackFrame, TestSummary } from '../dev'
import { bar } from '../diagram'
import { borderProps, mutedProps, tint } from './style'

const shortPath = (file: string, max: number): string => (file.length <= max ? file : `…${file.slice(file.length - max + 1)}`)

const fileHref = (file: string, line?: number): string | null =>
  /^\/[^\s\u0000-\u001f\u007f:?#]*$/.test(file) && !file.split('/').includes('..') ? `file://${encodeURI(file)}${line ? `#L${line}` : ''}` : null

export const dangerRow = (dangers: readonly Danger[], ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const top = dangers[0]!
  const color = top.level === 'high' ? t.danger : t.warning
  const rest = dangers.length > 1 ? ` (+${dangers.length - 1} more)` : ''
  return (
    <Text bold {...tint(ctx, color)}>
      {top.level === 'high' ? '▲ DANGER' : '▲ careful'}: {top.reason}{rest}
    </Text>
  )
}

export const testCard = (summary: TestSummary, ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const total = summary.passed + summary.failed + summary.skipped
  const ok = summary.failed === 0
  const width = Math.max(10, Math.min(30, ctx.columns - 40))
  const ratio = total === 0 ? 0 : summary.passed / total
  const shown = summary.failures.slice(0, 8)
  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1} {...borderProps(ctx, ok ? t.success : t.danger)}>
      <Text>
        <Text bold {...tint(ctx, ok ? t.success : t.danger)}>{ok ? '✓' : '✗'} {summary.runner}</Text>
        <Text>  </Text>
        <Text {...tint(ctx, t.success)}>{bar(ratio, width)}</Text>
        <Text {...mutedProps(ctx)}>{' '.repeat(Math.max(0, width - Math.ceil(ratio * width)))}</Text>
        <Text>  {summary.passed} passed</Text>
        {summary.failed > 0 ? <Text {...tint(ctx, t.danger)}> · {summary.failed} failed</Text> : ''}
        {summary.skipped > 0 ? <Text {...mutedProps(ctx)}> · {summary.skipped} skipped</Text> : ''}
        {summary.durationMs !== undefined ? <Text {...mutedProps(ctx)}> · {(summary.durationMs / 1000).toFixed(1)}s</Text> : ''}
      </Text>
      {shown.map(f => (
        <Text wrap="truncate-end">
          <Text {...tint(ctx, t.danger)}>✗ </Text>
          <Text>{f.name}</Text>
          {f.file ? <Text {...tint(ctx, t.path)}>  {shortPath(f.file, 50)}{f.line ? `:${f.line}` : ''}</Text> : ''}
          {f.message ? <Text {...mutedProps(ctx)}>  {f.message.split('\n')[0]}</Text> : ''}
        </Text>
      ))}
      {summary.failures.length > shown.length ? <Text {...mutedProps(ctx)}>… {summary.failures.length - shown.length} more failures</Text> : ''}
    </Box>
  )
}

export const stackCard = (headline: string | null, frames: readonly StackFrame[], ctx: RenderCtx): RenderNode => {
  const { Box, Text, Link } = ctx.el
  const t = ctx.theme.tokens
  const own = frames.filter(f => !f.isLibrary)
  const shown = (own.length > 0 ? own : frames).slice(0, 8)
  const hidden = frames.length - shown.length
  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1} {...borderProps(ctx, t.danger)}>
      {headline ? <Text bold {...tint(ctx, t.danger)} wrap="truncate-end">{headline}</Text> : ''}
      {shown.map(f => {
        const where = `${shortPath(f.file, 60)}${f.line ? `:${f.line}` : ''}${f.col ? `:${f.col}` : ''}`
        const href = fileHref(f.file, f.line)
        return (
          <Text wrap="truncate-end">
            <Text {...mutedProps(ctx)}>  at </Text>
            {f.fn ? <Text>{f.fn} </Text> : ''}
            {href ? <Link href={href} label={where} /> : <Text {...tint(ctx, t.path)}>{where}</Text>}
          </Text>
        )
      })}
      {hidden > 0 ? <Text {...mutedProps(ctx)}>  … {hidden} library frames hidden</Text> : ''}
    </Box>
  )
}

export const httpCard = (res: HttpResponse, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const color = res.status >= 500 ? t.danger : res.status >= 400 ? t.warning : res.status >= 300 ? t.info : t.success
  const type = res.headers.find(h => h.name.toLowerCase() === 'content-type')?.value ?? res.bodyKind
  return (
    <Text>
      <Text bold {...tint(ctx, color)}>● HTTP {res.status} {res.statusText}</Text>
      <Text {...mutedProps(ctx)}>  {type} · {res.body.length} bytes</Text>
    </Text>
  )
}

export const turnFooter = (_word: string, duration: string, summary: string, ctx: RenderCtx, clock?: RenderNode): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  return (
    <Text>
      <Text {...tint(ctx, t.success)}>✓ </Text>
      <Text {...mutedProps(ctx)}>done in {duration}</Text>
      {clock ?? ''}
      {summary ? <Text {...mutedProps(ctx)}> · {summary}</Text> : ''}
    </Text>
  )
}

export type BandData = {
  contextPercent: number | null
  contextTokens: string | null
  costUsd: number | null
  limits: { label: string; percent: number; resetsIn: string | null; burn?: string | null }[]
  costRate?: string | null
  git: BranchStatus | null
  edits: { files: number; added: number; removed: number }
  notice?: { text: string; level: 'success' | 'warning' | 'danger' } | null
  agents?: AgentSummary
}

const levelColor = (ctx: RenderCtx, percent: number): string => {
  const t = ctx.theme.tokens
  return percent >= 85 ? t.danger : percent >= 70 ? t.warning : t.success
}

export const band = (data: BandData, ctx: RenderCtx, meter: (p: number, w: number) => string): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const narrow = ctx.columns < 110
  const sep = <Text {...mutedProps(ctx)}>│</Text>
  const parts: RenderNode[] = []
  if (data.notice) {
    const color = data.notice.level === 'success' ? t.success : data.notice.level === 'warning' ? t.warning : t.danger
    parts.push(<Text bold inverse={!ctx.theme.isMono} {...tint(ctx, color)}> {data.notice.text} </Text>)
  }
  const p = data.contextPercent
  parts.push(
    <Text>
      <Text {...mutedProps(ctx)}>context </Text>
      {p === null
        ? <Text {...mutedProps(ctx)}>waiting for first reply</Text>
        : <Text><Text {...tint(ctx, levelColor(ctx, p))}>{meter(p, narrow ? 8 : 12)} {Math.round(p)}%</Text>{data.contextTokens ? <Text {...mutedProps(ctx)}> of {data.contextTokens.split('/')[1]}</Text> : ''}</Text>}
    </Text>,
  )
  if (data.costUsd !== null) parts.push(<Text><Text {...mutedProps(ctx)}>cost </Text><Text {...tint(ctx, t.number)}>${data.costUsd.toFixed(2)}</Text>{data.costRate ? <Text {...mutedProps(ctx)}> {data.costRate}</Text> : ''}</Text>)
  for (const l of data.limits) {
    const label = l.label === '5h' ? '5-hour limit' : l.label === '7d' ? 'weekly limit' : l.label
    parts.push(
      <Text>
        <Text {...mutedProps(ctx)}>{narrow ? l.label : label} </Text>
        <Text {...tint(ctx, levelColor(ctx, l.percent))}>{Math.round(l.percent)}%</Text>
        {l.resetsIn ? <Text {...mutedProps(ctx)}>{narrow ? ` ↻${l.resetsIn}` : ` resets in ${l.resetsIn}`}</Text> : ''}
        {l.burn ? <Text bold {...tint(ctx, t.warning)}> {l.burn}</Text> : ''}
      </Text>,
    )
  }
  if (data.git) {
    const g = data.git
    const dirty = g.staged + g.unstaged + g.untracked
    parts.push(
      <Text>
        <Text {...tint(ctx, t.accent)}>⎇ {g.branch}</Text>
        {dirty > 0 ? <Text {...tint(ctx, t.warning)}> {dirty} changed</Text> : <Text {...tint(ctx, t.success)}> clean</Text>}
        {g.ahead > 0 ? <Text {...tint(ctx, t.info)}> ↑{g.ahead}</Text> : ''}
        {g.behind > 0 ? <Text {...tint(ctx, t.warning)}> ↓{g.behind}</Text> : ''}
      </Text>,
    )
  }
  if (data.agents && data.agents.running + data.agents.done + data.agents.failed > 0) parts.push(agentsChip(data.agents, ctx))
  if (data.edits.files > 0) {
    parts.push(
      <Text>
        <Text {...mutedProps(ctx)}>edited {data.edits.files} file{data.edits.files === 1 ? '' : 's'} </Text>
        <Text {...tint(ctx, t.success)}>+{data.edits.added}</Text>
        <Text {...tint(ctx, t.danger)}> −{data.edits.removed}</Text>
      </Text>,
    )
  }
  const joined: RenderNode[] = []
  parts.forEach((part, i) => {
    if (i > 0) joined.push(sep)
    joined.push(part)
  })
  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
      {joined}
    </Box>
  )
}

export type OutlineTurn = { index: number; prompt: string; codeBlocks: number; tools: number }
export type OutlineFile = { file: string; added: number; removed: number }

export const paneFrame = (ctx: RenderCtx, children: RenderNode[]): RenderNode => {
  const { Box } = ctx.el
  const depth = (ctx.theme as { depth?: string }).depth
  const bg = ctx.theme.isMono || (depth !== undefined && depth !== 'truecolor') ? {} : { backgroundColor: ctx.theme.tokens.background }
  return (
    <Box flexDirection="column" flexGrow={1} paddingX={1} {...bg}>
      {children}
    </Box>
  )
}

export const sectionHeader = (label: string, count: number | null, ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const head = count === null ? label : `${label} · ${count}`
  const rule = '─'.repeat(Math.max(0, ctx.columns - Array.from(head).length - 3))
  return (
    <Box flexDirection="row" marginTop={1}>
      <Text bold {...tint(ctx, t.accent)}>{head} </Text>
      <Text {...mutedProps(ctx)}>{rule}</Text>
    </Box>
  )
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

export const outline = (
  turns: readonly OutlineTurn[],
  files: readonly OutlineFile[],
  ctx: RenderCtx,
  actions: { copyTurn: (index: number) => void; copyFile: (file: string) => void },
  room: number,
): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const t = ctx.theme.tokens
  const fileRoom = Math.min(files.length, Math.max(3, Math.floor(room / 3)))
  const turnRoom = Math.max(2, Math.floor((room - fileRoom - 6) / 2))
  const shownTurns = turns.slice(-turnRoom)
  const width = Math.max(10, ctx.columns - 8)
  const maxChange = Math.max(1, ...files.map(f => f.added + f.removed))
  const last = turns[turns.length - 1]?.index
  const body: RenderNode[] = [sectionHeader('Turns', turns.length, ctx)]
  if (turns.length === 0) body.push(<Text {...mutedProps(ctx)}>No turns yet.</Text>)
  if (turns.length > shownTurns.length) body.push(<Text {...mutedProps(ctx)}>… {turns.length - shownTurns.length} earlier</Text>)
  for (const turn of shownTurns) {
    const meta = [turn.codeBlocks > 0 ? plural(turn.codeBlocks, 'code block') : '', turn.tools > 0 ? plural(turn.tools, 'tool call') : ''].filter(Boolean).join(' · ')
    body.push(
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text bold {...tint(ctx, turn.index === last ? t.accent : t.number)}>{turn.index === last ? '▸' : ' '}{String(turn.index).padStart(3, ' ')}  </Text>
          <Text wrap="truncate-end" {...tint(ctx, t.text)}>{turn.prompt.replace(/\s+/g, ' ').slice(0, width)}</Text>
        </Box>
        {meta || turn.codeBlocks > 0 ? (
          <Box flexDirection="row" columnGap={2}>
            <Text {...mutedProps(ctx)}>      {meta || 'no tools'}</Text>
            {turn.codeBlocks > 0 ? <Button key={`copy-turn-${turn.index}`} plain label="copy code" hover={{ underline: true }} onPress={() => actions.copyTurn(turn.index)} /> : ''}
          </Box>
        ) : ''}
      </Box>,
    )
  }
  body.push(sectionHeader('Files touched', files.length, ctx))
  if (files.length === 0) body.push(<Text {...mutedProps(ctx)}>No edits yet.</Text>)
  for (const f of files.slice(-fileRoom)) {
    const share = Math.max(1, Math.round(((f.added + f.removed) / maxChange) * 6))
    body.push(
      <Box flexDirection="row">
        <Text {...tint(ctx, t.success)}>{`+${f.added}`.padStart(5, ' ')}</Text>
        <Text {...tint(ctx, t.danger)}>{`−${f.removed}`.padStart(5, ' ')} </Text>
        <Text {...tint(ctx, t.accent)}>{'▮'.repeat(share)}</Text>
        <Text {...mutedProps(ctx)}>{'▯'.repeat(6 - share)} </Text>
        <Button key={`file-${f.file}`} plain label={shortPath(f.file, Math.max(10, ctx.columns - 22))} hover={{ underline: true }} onPress={() => actions.copyFile(f.file)} />
      </Box>,
    )
  }
  body.push(<Text> </Text>)
  body.push(<Text {...mutedProps(ctx)}>press a row to copy · /lumen search · /lumen export</Text>)
  return paneFrame(ctx, body)
}

export const themePicker = (themes: readonly { name: string; theme: import('../contracts').Theme }[], current: string, ctx: RenderCtx, onPick: (name: string) => void): RenderNode => {
  const { Box, Text } = ctx.el
  const { Select } = ctx.el as Extract<import('../contracts').Elements, { Select: unknown }>
  const width = Math.max(...themes.map(x => x.name.length)) + 2
  const options = [...themes.map(({ name, theme }) => ({ value: name, label: `${name.padEnd(width, ' ')}${theme.isMono ? 'mono' : theme.isDark ? 'dark' : 'light'}${name === 'okabe-ito' || name === 'high-contrast' ? ' · colorblind-safe' : ''}` })), { value: 'random', label: `${'random'.padEnd(width, ' ')}a dark theme each launch` }]
  return (
    <Box flexDirection="column">
      <Text bold>Pick a theme <Text bold={false}>· ↑↓ move · Enter apply · Esc close</Text></Text>
      <Select key="lumen-theme" label="theme " options={options} value={current} autoFocus onSelect={value => onPick(value)} />
      <Text> </Text>
      {themeGallery(themes, current, ctx)}
    </Box>
  )
}

export const themeGallery = (themes: readonly { name: string; theme: import('../contracts').Theme }[], current: string, ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  const width = Math.max(...themes.map(x => x.name.length)) + 2
  return (
    <Box flexDirection="column">
      <Text bold>{themes.length} themes · current: {current}</Text>
      {themes.map(({ name, theme }) => {
        const k = theme.tokens
        const swatches = [k.accent, k.heading, k.link, k.success, k.warning, k.danger, ...k.series.slice(0, 6)]
        const mark = name === current ? '✓ ' : '  '
        return (
          <Box flexDirection="row">
            <Text bold={name === current}>{(mark + name).padEnd(width + 2, ' ')}</Text>
            {theme.isMono ? <Text>bold and dim only</Text> : <Text>{swatches.map(c => <Text color={c}>■ </Text>)}</Text>}
            <Text>{theme.isMono ? '' : theme.isDark ? ' dark' : ' light'}{name === 'okabe-ito' || name === 'high-contrast' ? ' · colorblind-safe' : ''}</Text>
          </Box>
        )
      })}
      <Text>switch with /lumen theme {'<name>'}</Text>
    </Box>
  )
}
