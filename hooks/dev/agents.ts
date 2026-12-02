import { formatDuration } from './turnSummary'

export type AgentStatus = 'running' | 'done' | 'failed' | 'stopped' | 'background'

export type AgentRun = {
  id: string
  toolUseId?: string
  agentId?: string
  description: string
  type: string
  model?: string
  status: AgentStatus
  startedAt: number
  endedAt?: number
  durationMs?: number
  tokens?: number
  toolUses?: number
  linesAdded?: number
  linesRemoved?: number
  reads?: number
  bashRuns?: number
  worktree?: string
  summary?: string
  report?: string
  parentId?: string
}

export type SpawnInput = {
  tool_use_id: string
  description?: string
  subagentType?: string
  model?: string
  background?: boolean
  parentAgentId?: string
}

export type TaskInfo = { id?: string; status?: string; type?: string; toolUseId?: string; durationMs?: number }

export type AgentSummary = { running: number; done: number; failed: number; totalTokens: number; totalDurationMs: number }

export const MAX_RUNS = 200
const SUMMARY_MAX = 160
const REPORT_MAX = 4000

export const fmtDuration = (ms: number): string => formatDuration(ms)

export const fmtTokens = (n: number): string => {
  if (!Number.isFinite(n) || n < 0) return '0'
  if (n < 1000) return String(Math.round(n))
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`
}

export const colorIndex = (id: string): number => {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) % 4096
}

export const isLive = (r: AgentRun): boolean => r.status === 'running' || r.status === 'background'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined)

export const firstLine = (text: string, max = SUMMARY_MAX): string | undefined => {
  const tagged = /<(?:summary|result)>([\s\S]*?)<\/(?:summary|result)>/.exec(text)
  const source = tagged?.[1] ?? text
  for (const raw of source.split('\n')) {
    const line = raw.replace(/^[\s#>*\-•]+/, '').replace(/\*\*/g, '').trim()
    if (line === '' || /^<\/?[a-z-]+>$/i.test(line)) continue
    const chars = Array.from(line)
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : line
  }
  return undefined
}

const reportText = (output: unknown): string | undefined => {
  if (typeof output === 'string') return output
  if (!isRecord(output)) return undefined
  const rep = output.handbackReport
  if (isRecord(rep) && typeof rep.text === 'string') return rep.text
  const content = output.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const parts = content.map(c => (isRecord(c) && typeof c.text === 'string' ? c.text : '')).filter(Boolean)
    return parts.length > 0 ? parts.join('\n') : undefined
  }
  return undefined
}

const cap = (runs: AgentRun[]): AgentRun[] => {
  let extra = runs.length - MAX_RUNS
  if (extra <= 0) return runs
  const out: AgentRun[] = []
  for (const r of runs) {
    if (extra > 0 && !isLive(r)) extra--
    else out.push(r)
  }
  return out.length > MAX_RUNS ? out.slice(out.length - MAX_RUNS) : out
}

const patch = (runs: readonly AgentRun[], match: (r: AgentRun) => boolean, fn: (r: AgentRun) => AgentRun): AgentRun[] => {
  const i = runs.findIndex(match)
  if (i < 0) return runs as AgentRun[]
  const next = runs.slice()
  next[i] = fn(runs[i]!)
  return next
}

export const onSpawn = (runs: readonly AgentRun[], input: SpawnInput, now: number): AgentRun[] => {
  if (!input.tool_use_id || runs.some(r => r.toolUseId === input.tool_use_id)) return runs as AgentRun[]
  const run: AgentRun = {
    id: input.tool_use_id,
    toolUseId: input.tool_use_id,
    description: str(input.description) ?? 'agent',
    type: str(input.subagentType) ?? 'general-purpose',
    status: input.background ? 'background' : 'running',
    startedAt: now,
  }
  if (input.model) run.model = input.model
  if (input.parentAgentId) run.parentId = input.parentAgentId
  return cap([...runs, run])
}

export const onSpawned = (runs: readonly AgentRun[], toolUseId: string, agentId: string): AgentRun[] =>
  patch(runs, r => r.toolUseId === toolUseId, r => ({ ...r, agentId }))

const applyStats = (run: AgentRun, out: Record<string, unknown>): AgentRun => {
  const next = { ...run }
  const tokens = num(out.totalTokens)
  if (tokens !== undefined) next.tokens = tokens
  const uses = num(out.totalToolUseCount)
  if (uses !== undefined) next.toolUses = uses
  const dur = num(out.totalDurationMs)
  if (dur !== undefined) next.durationMs = dur
  const stats = out.toolStats
  if (isRecord(stats)) {
    const added = num(stats.linesAdded)
    const removed = num(stats.linesRemoved)
    const reads = num(stats.readCount)
    const bash = num(stats.bashCount)
    if (added !== undefined) next.linesAdded = added
    if (removed !== undefined) next.linesRemoved = removed
    if (reads !== undefined) next.reads = reads
    if (bash !== undefined) next.bashRuns = bash
  }
  const wt = str(out.worktreeBranch) ?? str(out.worktreePath)
  if (wt) next.worktree = wt
  const model = str(out.resolvedModel)
  if (model) next.model = model
  const aType = str(out.agentType)
  if (aType) next.type = aType
  return next
}

const withReport = (run: AgentRun, output: unknown): AgentRun => {
  const text = reportText(output)
  if (text === undefined) return run
  const summary = firstLine(text)
  return { ...run, ...(summary ? { summary } : {}), report: text.slice(0, REPORT_MAX) }
}

export const onAgentResult = (runs: readonly AgentRun[], toolUseId: string, output: unknown, now: number, isError = false): AgentRun[] =>
  patch(runs, r => r.toolUseId === toolUseId, run => {
    const rec = isRecord(output) ? output : undefined
    const status = rec ? str(rec.status) : undefined
    const failed = isError || (rec !== undefined && (rec.is_error === true || (typeof rec.error === 'string' && rec.error !== '')))
    if (failed) {
      const text = rec && typeof rec.error === 'string' ? rec.error : reportText(output)
      const summary = text ? firstLine(text) : undefined
      return { ...run, status: 'failed', endedAt: now, ...(summary ? { summary } : {}), ...(text ? { report: text.slice(0, REPORT_MAX) } : {}) }
    }
    if (rec && (status === 'async_launched' || status === 'remote_launched')) {
      const id = str(rec.agentId) ?? str(rec.taskId)
      const desc = str(rec.description)
      const base: AgentRun = { ...run, status: 'background' }
      if (id) base.agentId = id
      if (desc && run.description === 'agent') base.description = desc
      const model = str(rec.resolvedModel)
      if (model) base.model = model
      return base
    }
    const id = rec ? str(rec.agentId) : undefined
    const base: AgentRun = { ...run, status: 'done', endedAt: now }
    if (id) base.agentId = id
    return withReport(rec ? applyStats(base, rec) : base, output)
  })

const taskStatus = (s: string | undefined): AgentStatus => {
  const v = (s ?? '').toLowerCase()
  if (v === 'failed' || v === 'error' || v === 'errored') return 'failed'
  if (v === 'killed' || v === 'stopped' || v === 'cancelled' || v === 'canceled') return 'stopped'
  return 'done'
}

export const onTaskNotification = (runs: readonly AgentRun[], task: TaskInfo, text: string, now: number): AgentRun[] =>
  patch(
    runs,
    r => (task.toolUseId !== undefined && r.toolUseId === task.toolUseId) || (task.id !== undefined && (r.agentId === task.id || r.id === task.id)),
    run => {
      const summary = firstLine(text)
      const next: AgentRun = { ...run, status: taskStatus(task.status), endedAt: now }
      if (task.durationMs !== undefined && task.durationMs >= 0) next.durationMs = task.durationMs
      if (task.id && !next.agentId) next.agentId = task.id
      if (summary) next.summary = summary
      if (text.trim()) next.report = text.slice(0, REPORT_MAX)
      return next
    },
  )

export const onToolCall = (runs: readonly AgentRun[], agentId: string | undefined): AgentRun[] =>
  agentId === undefined ? (runs as AgentRun[]) : patch(runs, r => r.agentId === agentId && isLive(r), r => ({ ...r, toolUses: (r.toolUses ?? 0) + 1 }))

export const elapsedOf = (run: AgentRun, now: number): number => run.durationMs ?? Math.max(0, (run.endedAt ?? now) - run.startedAt)

export const summarize = (runs: readonly AgentRun[], now: number): AgentSummary => {
  const out: AgentSummary = { running: 0, done: 0, failed: 0, totalTokens: 0, totalDurationMs: 0 }
  for (const r of runs) {
    if (isLive(r)) out.running++
    else if (r.status === 'done') out.done++
    else if (r.status === 'failed') out.failed++
    out.totalTokens += r.tokens ?? 0
    if (!isLive(r)) out.totalDurationMs += elapsedOf(r, now)
  }
  return out
}

export const orderRuns = (runs: readonly AgentRun[]): AgentRun[] => {
  const known = new Set(runs.flatMap(r => [r.id, r.agentId].filter((x): x is string => !!x)))
  const rank = (r: AgentRun): number => (isLive(r) ? 0 : 1)
  const cmp = (a: AgentRun, b: AgentRun): number => rank(a) - rank(b) || b.startedAt - a.startedAt
  const children = (r: AgentRun): AgentRun[] => runs.filter(c => c.parentId !== undefined && c !== r && (c.parentId === r.id || c.parentId === r.agentId)).sort(cmp)
  const roots = runs.filter(r => r.parentId === undefined || !known.has(r.parentId) || r.parentId === r.id || r.parentId === r.agentId).sort(cmp)
  const out: AgentRun[] = []
  const seen = new Set<AgentRun>()
  const visit = (r: AgentRun): void => {
    if (seen.has(r)) return
    seen.add(r)
    out.push(r)
    children(r).forEach(visit)
  }
  roots.forEach(visit)
  runs.forEach(visit)
  return out
}

export const depthOf = (run: AgentRun, runs: readonly AgentRun[]): number => {
  let depth = 0
  let cur: AgentRun | undefined = run
  while (cur?.parentId !== undefined && depth < 6) {
    const pid: string = cur.parentId
    const parent: AgentRun | undefined = runs.find(r => r !== cur && (r.id === pid || r.agentId === pid))
    if (!parent) break
    depth++
    cur = parent
  }
  return depth
}
