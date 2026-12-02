import type { RenderNode } from 'claude-code'

import type { RenderCtx, RenderStyle } from '../contracts'
import { bgState, clockTime, formatSpan, monitorUntil } from '../dev/bgtask'
import type { BashLikeResult, MonitorResult } from '../dev/bgtask'
import { unifiedDiff } from '../dev/diff'
import { ciStatusOf } from '../dev/glab'
import type { CiStatus, GlabJob, GlabMr, GlabPipeline, GlabResult } from '../dev/glab'
import { testDeltaChip } from '../dev/testDelta'
import type { TestDelta } from '../dev/testDelta'
import type { TypecheckSummary } from '../dev/typecheck'
import { addRows, diffRows, parseDiff } from './codeView'
import { langOfPath } from './highlight'
import { progressBar } from './list'
import { borderProps, mutedProps, tint } from './style'

const fileHref = (file: string, line?: number): string | null =>
  /^\/[^\s\u0000-\u001f\u007f:?#]*$/.test(file) && !file.split('/').includes('..') ? `file://${encodeURI(file)}${line ? `#L${line}` : ''}` : null

const shortPath = (file: string, max: number): string => (file.length <= max ? file : `…${file.slice(file.length - max + 1)}`)

const clip = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1))}…`)

const FOLD_LINES = 6
const DIFF_LINES = 20

const foldButton = (ctx: RenderCtx, key: string, hidden: number, expanded: boolean): RenderNode => {
  const { Button } = ctx.el
  return <Button key={`${key}:fold`} dimColor label={expanded ? 'show less' : `+${hidden} more lines`} onPress={() => ctx.onToggleFold(key)} />
}

export type PlanState = 'proposed' | 'approved' | 'rejected' | 'edited'

export type PlanOpts = {
  state: PlanState
  filePath?: string
  render: (markdown: string) => RenderNode
}

const PATH_RE = /(?:^|[\s`'"(])((?:\.{0,2}\/)?[\w@.-]+(?:\/[\w@.-]+)+\.[A-Za-z][A-Za-z0-9]{0,5})(?=$|[\s`'",):;])/g
const BARE_RE = /`([\w@.-]+\.[A-Za-z][A-Za-z0-9]{0,5})`/g

export const planFiles = (plan: string, cap = 8): string[] => {
  const seen = new Set<string>()
  for (const re of [PATH_RE, BARE_RE]) {
    for (const m of plan.matchAll(re)) {
      const p = m[1]!
      if (/^https?:/.test(p) || /^\d+\.\d+/.test(p)) continue
      seen.add(p)
    }
  }
  return [...seen].slice(0, cap)
}

export const planSteps = (plan: string): number => plan.split('\n').filter(l => /^\s*(?:\d+[.)]|[-*]\s+\[[ xX]\])\s+\S/.test(l)).length

const statePill = (state: PlanState, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  if (state === 'approved') return <Text bold {...tint(ctx, t.success)}>✓ approved</Text>
  if (state === 'rejected') return <Text bold {...tint(ctx, t.danger)}>✗ rejected</Text>
  if (state === 'edited') return <Text bold {...tint(ctx, t.warning)}>✎ edited by you</Text>
  return <Text bold {...tint(ctx, t.accent)}>◌ proposed</Text>
}

export const planCard = (plan: string, ctx: RenderCtx, opts: PlanOpts): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const files = planFiles(plan)
  const steps = planSteps(plan)
  const color = opts.state === 'rejected' ? t.danger : opts.state === 'approved' ? t.success : opts.state === 'edited' ? t.warning : t.border
  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1} {...borderProps(ctx, color)}>
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold {...tint(ctx, t.accent)}>Plan</Text>
        {statePill(opts.state, ctx)}
      </Box>
      {opts.state === 'rejected' ? <Text {...mutedProps(ctx)}>revise and propose again</Text> : ''}
      {opts.render(plan)}
      {steps > 0 || files.length > 0 || opts.filePath ? (
        <Text wrap="truncate-end">
          {steps > 0 ? <Text {...mutedProps(ctx)}>{steps} {steps === 1 ? 'step' : 'steps'}</Text> : ''}
          {steps > 0 && files.length > 0 ? <Text {...mutedProps(ctx)}> · </Text> : ''}
          {files.map((f, i) => (
            <Text>
              {i > 0 ? <Text {...mutedProps(ctx)}> </Text> : ''}
              <Text {...tint(ctx, t.path)}>{f}</Text>
            </Text>
          ))}
          {opts.filePath && steps === 0 && files.length === 0 ? <Text {...mutedProps(ctx)}>{shortPath(opts.filePath, 60)}</Text> : ''}
        </Text>
      ) : (
        ''
      )}
    </Box>
  )
}

export type WebFetchResult = { url?: string; code: number; codeText?: string; bytes: number; durationMs: number; result: string }

export const hostPath = (url: string): string => url.replace(/^[a-z]+:\/\//i, '').replace(/^www\./, '').replace(/\/$/, '').split('#')[0]!

export const formatBytes = (n: number): string => {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export const statusClass = (code: number): 'success' | 'info' | 'warning' | 'danger' =>
  code >= 500 ? 'danger' : code >= 400 ? 'warning' : code >= 300 ? 'info' : 'success'

export const webFetchCard = (res: WebFetchResult, ctx: RenderCtx, url?: string): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const target = url ?? res.url
  const color = t[statusClass(res.code)]
  const lines = res.result.replace(/\s+$/, '').split('\n')
  const key = `${ctx.messageId}:webfetch:${target ?? res.code}`
  const expanded = ctx.folded.has(key)
  const foldable = lines.length > FOLD_LINES
  const shown = foldable && !expanded ? lines.slice(0, FOLD_LINES) : lines
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text bold {...tint(ctx, color)}>● {res.code}{res.codeText ? ` ${res.codeText}` : ''}</Text>
        {target ? <Text {...tint(ctx, t.link)}> · {clip(hostPath(target), 60)}</Text> : ''}
        <Text {...mutedProps(ctx)}> · {formatBytes(res.bytes)} · {res.durationMs}ms</Text>
      </Text>
      {res.result.trim() === '' ? '' : (
        <Box flexDirection="column" paddingLeft={2}>
          {shown.map(l => (
            <Text wrap="truncate-end">{l === '' ? ' ' : l}</Text>
          ))}
        </Box>
      )}
      {foldable ? <Box paddingLeft={2}>{foldButton(ctx, key, lines.length - FOLD_LINES, expanded)}</Box> : ''}
    </Box>
  )
}

export type NotebookEditInput = {
  notebook_path?: string
  cell_id?: string
  cell_number?: number
  cell_type?: string
  edit_mode?: string
  new_source?: string
  old_source?: string
}

export const notebookCellCard = (input: NotebookEditInput, ctx: RenderCtx, result?: { old_source?: string; new_source?: string; cell_type?: string; cell_id?: string; edit_mode?: string; error?: string }): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const t = ctx.theme.tokens
  const mode = result?.edit_mode ?? input.edit_mode ?? 'replace'
  const kind = result?.cell_type ?? input.cell_type ?? 'code'
  const which = input.cell_number !== undefined ? String(input.cell_number) : (result?.cell_id ?? input.cell_id ?? '?')
  const oldText = result?.old_source ?? input.old_source ?? ''
  const newText = mode === 'delete' ? '' : (result?.new_source ?? input.new_source ?? '')
  const rows = mode === 'insert' || oldText === '' ? addRows(newText.split('\n')) : parseDiff(unifiedDiff(oldText, newText).split('\n'))
  const key = `${ctx.messageId}:nbcell:${which}`
  const expanded = ctx.folded.has(key)
  const foldable = rows.length > DIFF_LINES
  const shown = foldable && !expanded ? rows.slice(0, DIFF_LINES) : rows
  const lang = kind === 'markdown' ? 'markdown' : input.notebook_path ? langOfPath(input.notebook_path) : 'python'
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text bold {...tint(ctx, t.path)}>cell {which}</Text>
        <Text {...mutedProps(ctx)}> · {kind} · {mode}</Text>
        {result?.error ? <Text {...tint(ctx, t.danger)}> · {clip(result.error, 60)}</Text> : ''}
      </Text>
      <Box flexDirection="column" paddingLeft={2}>
        {diffRows(shown, lang, ctx)}
      </Box>
      {foldable ? (
        <Box paddingLeft={2}>
          <Button key={`${key}:fold`} dimColor label={expanded ? 'show less' : `+${rows.length - DIFF_LINES} more lines`} onPress={() => ctx.onToggleFold(key)} />
        </Box>
      ) : (
        ''
      )}
    </Box>
  )
}

export type TodoItem = { content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string }

const marker = (style: RenderStyle['taskStyle'], done: boolean): string => {
  if (style === 'checks') return done ? '[✓]' : '[ ]'
  if (style === 'box') return done ? '✓' : '□'
  return done ? '✓' : '○'
}

export const todoCard = (oldTodos: readonly TodoItem[], newTodos: readonly TodoItem[], ctx: RenderCtx, taskStyle: RenderStyle['taskStyle'] = 'checks'): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const before = new Map(oldTodos.map(o => [o.content, o.status]))
  const done = newTodos.filter(x => x.status === 'completed').length
  return (
    <Box flexDirection="column">
      {taskStyle === 'progress' ? (
        <Text wrap="truncate-end">
          <Text {...tint(ctx, t.success)}>{progressBar(done, newTodos.length, 12)}</Text>
          <Text {...mutedProps(ctx)}> {done}/{newTodos.length}</Text>
        </Text>
      ) : (
        ''
      )}
      {newTodos.map(item => {
        const prev = before.get(item.content)
        const isNew = prev === undefined
        const lead = isNew ? '+ ' : '  '
        if (item.status === 'completed') {
          const fresh = prev !== 'completed'
          return (
            <Text wrap="truncate-end">
              <Text {...tint(ctx, t.success)}>{lead}{marker(taskStyle, true)} </Text>
              <Text strikethrough {...(fresh ? tint(ctx, t.success) : mutedProps(ctx))}>{item.content}</Text>
            </Text>
          )
        }
        if (item.status === 'in_progress') {
          return (
            <Text wrap="truncate-end">
              <Text bold {...tint(ctx, t.accent)}>{lead}◐ {item.activeForm || item.content}</Text>
            </Text>
          )
        }
        return (
          <Text wrap="truncate-end">
            <Text {...(isNew ? tint(ctx, t.success) : mutedProps(ctx))}>{lead}{marker(taskStyle, false)} </Text>
            <Text>{item.content}</Text>
          </Text>
        )
      })}
    </Box>
  )
}

export type TaskInput = { taskId?: string; subject?: string; status?: string; activeForm?: string }
export type TaskResult = { task?: { id?: string; subject?: string }; taskId?: string; updatedFields?: string[]; success?: boolean }

export const taskRow = (input: TaskInput, result: TaskResult | null | undefined, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const id = result?.task?.id ?? result?.taskId ?? input.taskId
  const subject = input.subject ?? result?.task?.subject
  const tag = id ? `#${id} ` : ''
  if (input.taskId === undefined && input.subject !== undefined) {
    return (
      <Text wrap="truncate-end">
        <Text bold {...tint(ctx, t.success)}>+ </Text>
        <Text {...mutedProps(ctx)}>{tag}</Text>
        <Text>{subject}</Text>
      </Text>
    )
  }
  const status = input.status
  const glyph = status === 'completed' ? '✓' : status === 'in_progress' ? '◐' : status === 'deleted' ? '⊘' : '○'
  const color = status === 'completed' ? t.success : status === 'in_progress' ? t.accent : status === 'deleted' ? t.danger : t.muted
  return (
    <Text wrap="truncate-end">
      <Text bold {...tint(ctx, color)}>{glyph} </Text>
      <Text {...mutedProps(ctx)}>{tag}</Text>
      {subject ? <Text strikethrough={status === 'completed'}>{subject}</Text> : ''}
      {status ? <Text {...mutedProps(ctx)}>{subject ? ' · ' : ''}{status.replace('_', ' ')}</Text> : ''}
    </Text>
  )
}

export const bgTaskBadge = (result: BashLikeResult | null | undefined, ctx: RenderCtx): RenderNode | null => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const s = bgState(result)
  if (!s) return null
  if (s.kind === 'background') {
    return (
      <Text>
        <Text bold {...tint(ctx, t.info)}>▷ running in background</Text>
        <Text {...mutedProps(ctx)}> · #{s.id}</Text>
      </Text>
    )
  }
  if (s.kind === 'timeout') {
    return (
      <Text>
        <Text bold {...tint(ctx, t.warning)}>◷ timed out after {formatSpan(s.ms)}</Text>
        {s.id ? <Text {...mutedProps(ctx)}> · moved to background #{s.id}</Text> : ''}
      </Text>
    )
  }
  return <Text bold {...tint(ctx, t.warning)}>⊘ interrupted</Text>
}

export const monitorBadge = (result: MonitorResult, ctx: RenderCtx, now: number): RenderNode | null => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const m = monitorUntil(result, now)
  if (!m) return null
  return (
    <Text>
      <Text bold {...tint(ctx, t.info)}>◐ watching</Text>
      <Text {...mutedProps(ctx)}>{m.until ? ` · until ${m.until}` : ' · until stopped'} · #{m.id}</Text>
    </Text>
  )
}

export { clockTime }

export const ciGlyph = (s: CiStatus): string =>
  s === 'success' ? '✓' : s === 'failed' ? '✗' : s === 'running' ? '◐' : s === 'pending' || s === 'created' ? '○' : s === 'manual' ? '◇' : s === 'canceled' || s === 'skipped' ? '⊘' : '?'

export const ciLabel = (s: CiStatus): string => (s === 'success' ? 'passed' : s === 'unknown' ? 'unknown' : s)

const ciColor = (s: CiStatus, ctx: RenderCtx): { color?: string; dimColor?: boolean } => {
  const t = ctx.theme.tokens
  if (s === 'success') return tint(ctx, t.success)
  if (s === 'failed') return tint(ctx, t.danger)
  if (s === 'running') return tint(ctx, t.info)
  if (s === 'pending' || s === 'created' || s === 'manual') return tint(ctx, t.warning)
  return mutedProps(ctx)
}

const jobsRow = (jobs: readonly GlabJob[], ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const stages: { name: string; jobs: GlabJob[] }[] = []
  for (const j of jobs) {
    const name = j.stage ?? ''
    let g = stages.find(s => s.name === name)
    if (!g) {
      g = { name, jobs: [] }
      stages.push(g)
    }
    g.jobs.push(j)
  }
  return (
    <Text wrap="truncate-end">
      {stages.map((s, i) => (
        <Text>
          {i > 0 ? <Text {...mutedProps(ctx)}>  </Text> : ''}
          {s.name ? <Text {...mutedProps(ctx)}>{s.name} </Text> : ''}
          {s.jobs.map(j => (
            <Text {...ciColor(j.status, ctx)}>{ciGlyph(j.status)}</Text>
          ))}
        </Text>
      ))}
    </Text>
  )
}

const mrLine = (mr: GlabMr, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const stateColor = mr.state === 'merged' ? t.important : mr.state === 'closed' ? t.danger : t.success
  return (
    <Text wrap="truncate-end">
      <Text bold {...tint(ctx, t.accent)}>!{mr.iid} </Text>
      <Text bold>{mr.title}</Text>
      <Text {...tint(ctx, stateColor)}> · {mr.state}</Text>
      {mr.source || mr.target ? <Text {...mutedProps(ctx)}> · {mr.source ?? '?'} → {mr.target ?? '?'}</Text> : ''}
      {mr.pipeline ? (
        <Text>
          <Text {...mutedProps(ctx)}> · pipeline </Text>
          <Text {...ciColor(mr.pipeline, ctx)}>{ciGlyph(mr.pipeline)} {ciLabel(mr.pipeline)}</Text>
        </Text>
      ) : (
        ''
      )}
      {mr.approvals ? (
        <Text {...(mr.approvals.have >= mr.approvals.need ? tint(ctx, t.success) : mutedProps(ctx))}> · {mr.approvals.have}/{mr.approvals.need} approvals</Text>
      ) : (
        ''
      )}
    </Text>
  )
}

const pipelineLines = (p: GlabPipeline, ctx: RenderCtx): RenderNode[] => {
  const { Text } = ctx.el
  const head = (
    <Text wrap="truncate-end">
      <Text bold {...ciColor(p.status, ctx)}>{ciGlyph(p.status)} pipeline{p.id ? ` #${p.id}` : ''} {ciLabel(p.status)}</Text>
      {p.ref ? <Text {...mutedProps(ctx)}> · {p.ref}</Text> : ''}
      {p.duration ? <Text {...mutedProps(ctx)}> · {p.duration}</Text> : ''}
    </Text>
  )
  return p.jobs.length > 0 ? [head, jobsRow(p.jobs, ctx)] : [head]
}

export const glabCard = (parsed: GlabResult | null, ctx: RenderCtx): RenderNode | null => {
  if (!parsed) return null
  const { Box, Text } = ctx.el
  if (parsed.kind === 'mr') {
    const shown = parsed.mrs.slice(0, 10)
    return (
      <Box flexDirection="column">
        {shown.map(m => mrLine(m, ctx))}
        {parsed.mrs.length > shown.length ? <Text {...mutedProps(ctx)}>… {parsed.mrs.length - shown.length} more</Text> : ''}
      </Box>
    )
  }
  const shown = parsed.pipelines.slice(0, 8)
  return <Box flexDirection="column">{shown.flatMap(p => pipelineLines(p, ctx))}</Box>
}

export { ciStatusOf }

export const typecheckCard = (summary: TypecheckSummary, ctx: RenderCtx): RenderNode => {
  const { Box, Text, Link } = ctx.el
  const t = ctx.theme.tokens
  const bad = summary.errors > 0
  const warnOnly = !bad && summary.warnings > 0
  const color = bad ? t.danger : warnOnly ? t.warning : t.success
  const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`
  const shown = summary.first.slice(0, 5)
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text bold {...tint(ctx, color)}>{bad ? '✗' : warnOnly ? '▲' : '✓'} {summary.tool}</Text>
        <Text {...tint(ctx, color)}> · {plural(summary.errors, 'error')}</Text>
        {summary.warnings > 0 ? <Text {...tint(ctx, t.warning)}> · {plural(summary.warnings, 'warning')}</Text> : ''}
        {summary.files.length > 0 ? <Text {...mutedProps(ctx)}> in {plural(summary.files.length, 'file')}</Text> : ''}
      </Text>
      {shown.map(d => {
        const where = `${shortPath(d.file, 48)}:${d.line}`
        const href = fileHref(d.file, d.line)
        return (
          <Text wrap="truncate-end">
            <Text {...tint(ctx, d.severity === 'error' ? t.danger : t.warning)}>  {d.severity === 'error' ? '✗' : '▲'} </Text>
            {href ? <Link href={href} label={where} /> : <Text {...tint(ctx, t.path)}>{where}</Text>}
            {d.code ? <Text {...mutedProps(ctx)}> {d.code}</Text> : ''}
            <Text> {clip(d.message, 80)}</Text>
          </Text>
        )
      })}
      {summary.first.length > shown.length || summary.errors + summary.warnings > shown.length ? (
        <Text {...mutedProps(ctx)}>  … {Math.max(summary.errors + summary.warnings, summary.first.length) - shown.length} more</Text>
      ) : (
        ''
      )}
    </Box>
  )
}

export const deltaChip = (delta: TestDelta, ctx: RenderCtx): RenderNode | null => {
  const { Text } = ctx.el
  const t = ctx.theme.tokens
  const chip = testDeltaChip(delta)
  if (!chip) return null
  const color = delta.newFailures.length > 0 ? t.danger : delta.fixed.length > 0 ? t.success : t.muted
  return <Text bold {...tint(ctx, color)}>{chip}</Text>
}
