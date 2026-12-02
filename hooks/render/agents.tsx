import type { RenderNode } from 'claude-code'

import type { RenderCtx } from '../contracts'
import { colorIndex, depthOf, elapsedOf, fmtDuration, fmtTokens, isLive, orderRuns, summarize, type AgentRun, type AgentSummary, type TaskInfo } from '../dev/agents'
import { shortPath, type Places } from '../dev/places'
import { paneFrame, sectionHeader } from './devcards'
import { mutedProps, resolveColorToken, tint } from './style'

const GLYPH: Record<AgentRun['status'], string> = { running: '◌', done: '✓', failed: '✗', stopped: '■', background: '»' }

const statusColor = (run: AgentRun, ctx: RenderCtx): string => {
  const t = ctx.theme.tokens
  return run.status === 'failed' ? t.danger : run.status === 'done' ? t.success : run.status === 'stopped' ? t.warning : t.info
}

const stripe = (run: AgentRun, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const color = resolveColorToken(ctx, `series:${colorIndex(run.agentId ?? run.id)}`)
  return <Text {...(color ? { color } : {})}>▌</Text>
}

const statusText = (run: AgentRun, now: number): string => {
  if (isLive(run)) return `${GLYPH[run.status]} ${fmtDuration(elapsedOf(run, now))}`
  return GLYPH[run.status]
}

const metaParts = (run: AgentRun, now: number): string[] => {
  const parts: string[] = []
  const dur = elapsedOf(run, now)
  if (!isLive(run) && dur > 0) parts.push(fmtDuration(dur))
  if (run.tokens !== undefined) parts.push(`${fmtTokens(run.tokens)} tokens`)
  if (run.toolUses !== undefined) parts.push(`${run.toolUses} tools`)
  return parts
}

export const agentMeta = (run: AgentRun, now: number): string => {
  const parts = metaParts(run, now)
  if (run.linesAdded !== undefined || run.linesRemoved !== undefined) parts.push(`+${run.linesAdded ?? 0} −${run.linesRemoved ?? 0}`)
  if (run.reads !== undefined) parts.push(`${run.reads} reads`)
  if (run.bashRuns !== undefined) parts.push(`${run.bashRuns} bash`)
  return parts.join(' · ')
}

export const agentCard = (run: AgentRun, ctx: RenderCtx, places: Places, now: number = run.endedAt ?? run.startedAt): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const t = ctx.theme.tokens
  const meta = agentMeta(run, now)
  const foldKey = `agent:${run.id}`
  const open = ctx.folded.has(foldKey)
  const summary = run.summary ?? ''
  const long = Array.from(summary).length > Math.max(20, ctx.columns - 6)
  const worktree = run.worktree ? (run.worktree.startsWith('/') ? shortPath(run.worktree, places) : run.worktree) : ''
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        {stripe(run, ctx)}
        <Text bold {...tint(ctx, t.accent)}> ◆ {run.type}</Text>
        <Text> · {run.description} </Text>
        <Text bold {...tint(ctx, statusColor(run, ctx))}>{statusText(run, now)}</Text>
      </Text>
      {meta || worktree ? (
        <Text wrap="truncate-end" {...mutedProps(ctx)}>
          {'  '}{meta}{meta && worktree ? ' · ' : ''}{worktree ? `⎇ ${worktree}` : ''}
        </Text>
      ) : ''}
      {summary ? (
        <Box flexDirection="row" columnGap={1}>
          <Text wrap={open ? 'wrap' : 'truncate-end'} {...mutedProps(ctx)}>{'  '}{summary}</Text>
          {long ? <Button key={`fold-${run.id}`} plain label={open ? 'less' : 'more'} hover={{ underline: true }} onPress={() => ctx.onToggleFold(foldKey)} /> : ''}
        </Box>
      ) : ''}
    </Box>
  )
}

export const countsLine = (s: AgentSummary): string => {
  const parts: string[] = []
  if (s.running > 0) parts.push(`${s.running} running`)
  if (s.done > 0) parts.push(`${s.done} done`)
  if (s.failed > 0) parts.push(`${s.failed} failed`)
  if (s.totalTokens > 0) parts.push(`${fmtTokens(s.totalTokens)} tokens`)
  return parts.join(' · ')
}

export const agentsPane = (
  runs: readonly AgentRun[],
  ctx: RenderCtx,
  actions: { copySummary: (id: string) => void; focusAgent?: (id: string) => void },
  room: number,
  now: number = Math.max(0, ...runs.map(r => r.endedAt ?? r.startedAt)),
): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const s = summarize(runs, now)
  const ordered = orderRuns(runs)
  const rows = Math.max(2, Math.floor((room - 6) / 2))
  const shown = ordered.slice(0, rows)
  const body: RenderNode[] = [sectionHeader('Agents', runs.length, ctx)]
  if (runs.length === 0) body.push(<Text {...mutedProps(ctx)}>No agents yet.</Text>)
  else body.push(<Text {...mutedProps(ctx)}>{countsLine(s)}</Text>)
  const clip = (text: string, width: number): string => (Array.from(text).length > width ? `${Array.from(text).slice(0, Math.max(1, width - 1)).join('')}…` : text)
  for (const run of shown) {
    const depth = depthOf(run, ordered)
    const indent = '  '.repeat(depth)
    const status = statusText(run, now)
    const descWidth = Math.max(10, ctx.columns - depth * 2 - Array.from(status).length - 6)
    const meta = [run.type, ...metaParts(run, now)].filter(Boolean).join(' · ')
    body.push(
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text>{indent}</Text>
          {stripe(run, ctx)}
          <Text bold {...tint(ctx, statusColor(run, ctx))}> {status} </Text>
          <Button key={`agent-${run.id}`} plain label={clip(run.description || run.type, descWidth)} hover={{ underline: true }} onPress={() => actions.copySummary(run.id)} />
          {actions.focusAgent && run.agentId ? <Button key={`focus-${run.id}`} plain label="open" hover={{ underline: true }} onPress={() => actions.focusAgent?.(run.agentId!)} /> : ''}
        </Box>
        <Text {...mutedProps(ctx)}>{indent}   {clip(meta, Math.max(10, ctx.columns - depth * 2 - 7))}</Text>
      </Box>,
    )
  }
  if (ordered.length > shown.length) body.push(<Text {...mutedProps(ctx)}>… {ordered.length - shown.length} older</Text>)
  body.push(<Text> </Text>)
  body.push(<Text {...mutedProps(ctx)}>press a row to copy its report</Text>)
  return paneFrame(ctx, body)
}

export const agentsChip = (s: AgentSummary, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const total = s.running + s.done + s.failed
  if (total === 0) return <Text>{''}</Text>
  const color = s.failed > 0 ? t.danger : s.running > 0 ? t.accent : t.success
  return (
    <Text {...tint(ctx, color)}>
      ◆ {total} agent{total === 1 ? '' : 's'}
      {s.running > 0 ? ` · ${s.running} running` : s.failed > 0 ? ` · ${s.failed} failed` : ''}
    </Text>
  )
}

export const taskNotificationRow = (task: TaskInfo, text: string, ctx: RenderCtx, run?: AgentRun): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const status = (task.status ?? 'completed').toLowerCase()
  const failed = status === 'failed' || status === 'error'
  const killed = status === 'killed' || status === 'stopped'
  const color = failed ? t.danger : killed ? t.warning : t.success
  const verb = failed ? 'failed' : killed ? 'was stopped' : 'finished'
  const what = run ? `${run.type} ${run.description}` : task.type ?? 'task'
  const dur = task.durationMs !== undefined ? ` in ${fmtDuration(task.durationMs)}` : ''
  const line = text.split('\n').map(l => l.replace(/<[^>]+>/g, '').trim()).find(l => l !== '') ?? ''
  const desc = run?.description ?? /"([^"]+)"/.exec(line)?.[1] ?? line
  const glyph = failed ? '×' : killed ? '○' : '✓'
  const { Box } = ctx.el
  void what
  return (
    <Box marginTop={1}>
      <Text wrap="truncate-end">
        <Text {...tint(ctx, color)}>{glyph} </Text>
        <Text {...mutedProps(ctx)}>Background {run ? 'agent' : 'task'} {verb}{dur}</Text>
        {desc ? <Text {...mutedProps(ctx)}> · {desc}</Text> : ''}
      </Text>
    </Box>
  )
}
