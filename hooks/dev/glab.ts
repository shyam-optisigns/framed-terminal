import { stripAnsi } from './ansi'

export type CiStatus = 'success' | 'failed' | 'running' | 'pending' | 'canceled' | 'skipped' | 'manual' | 'created' | 'unknown'

export type GlabJob = { name: string; status: CiStatus; stage?: string; duration?: string }

export type GlabPipeline = { id?: string; status: CiStatus; ref?: string; duration?: string; url?: string; jobs: GlabJob[] }

export type GlabMr = {
  iid: number
  title: string
  state: string
  source?: string
  target?: string
  pipeline?: CiStatus
  approvals?: { have: number; need: number }
  mergeStatus?: string
  url?: string
}

export type GlabResult = { kind: 'mr'; mrs: GlabMr[] } | { kind: 'ci'; pipelines: GlabPipeline[] }

export const ciStatusOf = (raw: string | null | undefined): CiStatus => {
  const s = (raw ?? '').toLowerCase().trim()
  if (s === 'success' || s === 'passed') return 'success'
  if (s === 'failed' || s === 'failure') return 'failed'
  if (s === 'running') return 'running'
  if (s === 'pending' || s === 'waiting_for_resource' || s === 'preparing' || s === 'scheduled') return 'pending'
  if (s === 'canceled' || s === 'cancelled' || s === 'canceling') return 'canceled'
  if (s === 'skipped') return 'skipped'
  if (s === 'manual') return 'manual'
  if (s === 'created') return 'created'
  return 'unknown'
}

const stateOf = (raw: string): string => {
  const s = raw.toLowerCase().trim()
  return s === 'open' ? 'opened' : s
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

const mrFromJson = (o: Record<string, unknown>): GlabMr | null => {
  if (typeof o.iid !== 'number' || typeof o.title !== 'string') return null
  const pipe = isObj(o.pipeline) ? str(o.pipeline.status) : isObj(o.head_pipeline) ? str(o.head_pipeline.status) : undefined
  const ap = isObj(o.approvals) ? o.approvals : null
  let approvals: GlabMr['approvals']
  if (ap && Array.isArray(ap.approved_by) && typeof ap.approvals_required === 'number') {
    approvals = { have: ap.approved_by.length, need: ap.approvals_required }
  }
  return {
    iid: o.iid,
    title: o.title,
    state: stateOf(str(o.state) ?? 'unknown'),
    source: str(o.source_branch),
    target: str(o.target_branch),
    pipeline: pipe ? ciStatusOf(pipe) : undefined,
    approvals,
    mergeStatus: str(o.detailed_merge_status) ?? str(o.merge_status),
    url: str(o.web_url),
  }
}

const pipelineFromJson = (o: Record<string, unknown>): GlabPipeline | null => {
  if (typeof o.id !== 'number' || typeof o.status !== 'string' || (!('sha' in o) && !('ref' in o))) return null
  if (typeof o.iid === 'number' && typeof o.title === 'string') return null
  return {
    id: String(o.id),
    status: ciStatusOf(o.status),
    ref: str(o.ref),
    duration: typeof o.duration === 'number' ? fmtSeconds(o.duration) : undefined,
    url: str(o.web_url),
    jobs: [],
  }
}

const fmtSeconds = (s: number): string => {
  const t = Math.round(s)
  return t >= 60 ? `${Math.floor(t / 60)}m ${t % 60}s` : `${t}s`
}

const jobsFromJson = (arr: unknown[]): GlabJob[] | null => {
  const jobs: GlabJob[] = []
  for (const j of arr) {
    if (!isObj(j) || typeof j.name !== 'string' || typeof j.status !== 'string' || typeof j.stage !== 'string') return null
    jobs.push({ name: j.name, status: ciStatusOf(j.status), stage: j.stage, duration: typeof j.duration === 'number' ? fmtSeconds(j.duration) : undefined })
  }
  return jobs.length > 0 ? jobs : null
}

const parseJson = (text: string): GlabResult | null => {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const items = Array.isArray(data) ? data : [data]
  if (items.length === 0) return null
  const jobs = Array.isArray(data) ? jobsFromJson(data) : null
  if (jobs) return { kind: 'ci', pipelines: [{ status: rollup(jobs), jobs }] }
  const mrs = items.map(i => (isObj(i) ? mrFromJson(i) : null))
  if (mrs.every(Boolean)) return { kind: 'mr', mrs: mrs as GlabMr[] }
  const pipes = items.map(i => (isObj(i) ? pipelineFromJson(i) : null))
  if (pipes.every(Boolean)) return { kind: 'ci', pipelines: pipes as GlabPipeline[] }
  return null
}

const rollup = (jobs: GlabJob[]): CiStatus => {
  if (jobs.some(j => j.status === 'failed')) return 'failed'
  if (jobs.some(j => j.status === 'running')) return 'running'
  if (jobs.some(j => j.status === 'pending' || j.status === 'created')) return 'pending'
  if (jobs.every(j => j.status === 'success' || j.status === 'skipped' || j.status === 'manual')) return 'success'
  return 'unknown'
}

const parseMrView = (lines: string[]): GlabMr | null => {
  const kv = new Map<string, string>()
  for (const line of lines) {
    if (line === '--') break
    const m = /^([a-z_ ]+):\s*(.*)$/.exec(line)
    if (m && !kv.has(m[1]!.trim())) kv.set(m[1]!.trim(), m[2]!.trim())
  }
  const num = Number(kv.get('number'))
  const title = kv.get('title')
  if (!title || !Number.isFinite(num) || num <= 0 || !kv.has('state')) return null
  const ap = /^(\d+)\s*\/\s*(\d+)/.exec(kv.get('approvals') ?? '')
  const pipe = kv.get('pipeline')
  return {
    iid: num,
    title,
    state: stateOf(kv.get('state')!),
    source: kv.get('source_branch') ?? kv.get('source branch') ?? undefined,
    target: kv.get('target_branch') ?? kv.get('target branch') ?? undefined,
    pipeline: pipe ? ciStatusOf(pipe) : undefined,
    approvals: ap ? { have: +ap[1]!, need: +ap[2]! } : undefined,
    url: kv.get('url') || undefined,
  }
}

const parseMrList = (lines: string[]): GlabMr[] => {
  const mrs: GlabMr[] = []
  for (const line of lines) {
    const m = /^!(\d+)\t[^\t]*\t(.*?)\t\(([^)]*)\)\s*(←|→)\s*\(([^)]*)\)\s*$/.exec(line)
    if (!m) continue
    const left = m[3]!
    const right = m[5]!
    const arrowLeft = m[4] === '←'
    mrs.push({ iid: +m[1]!, title: m[2]!.trim(), state: 'opened', target: arrowLeft ? left : right, source: arrowLeft ? right : left })
  }
  const header = lines.find(l => /^Showing \d+ (\w+) merge requests?/.test(l))
  const st = header ? /^Showing \d+ (\w+) merge/.exec(header)![1]! : 'opened'
  return mrs.map(m => ({ ...m, state: stateOf(st) }))
}

const JOB_PAREN = /^\s*\((\w+)\)\s*•\s*(?:(\d+m\s*)?(\d+s)\s+)?(?:([\w.-]+):\s*)?(.+?)\s*$/
const JOB_GLYPH = /^\s+([✓✗●○⊘◐])\s+(.+?)(?:\s+\(([\dms ]+)\))?\s*$/

const glyphStatus = (g: string): CiStatus =>
  g === '✓' ? 'success' : g === '✗' ? 'failed' : g === '◐' || g === '●' ? 'running' : g === '○' ? 'pending' : 'skipped'

const parseCi = (lines: string[]): GlabPipeline | null => {
  const jobs: GlabJob[] = []
  let stage: string | undefined
  let id: string | undefined
  let status: CiStatus | undefined
  let url: string | undefined
  let ref: string | undefined
  let duration: string | undefined
  for (const line of lines) {
    const state = /^Pipeline state:\s*(\w+)/i.exec(line)
    if (state) status = ciStatusOf(state[1])
    const u = /^Pipeline url:\s*(\S+)/i.exec(line)
    if (u) {
      url = u[1]
      const pid = /pipelines\/(\d+)/.exec(u[1]!)
      if (pid) id = pid[1]
    }
    const r = /^Pipeline ref:\s*(\S+)/i.exec(line)
    if (r) ref = r[1]
    const head = /^#?\s*Pipeline\s+#(\d+)/i.exec(line)
    if (head) id = head[1]
    const dur = /^Duration:\s*(.+)$/i.exec(line)
    if (dur) duration = dur[1]!.trim()
    const stageHead = /^([\w.-]+):\s*$/.exec(line)
    if (stageHead) {
      stage = stageHead[1]
      continue
    }
    const g = JOB_GLYPH.exec(line)
    if (g) {
      jobs.push({ name: g[2]!, status: glyphStatus(g[1]!), stage, duration: g[3] })
      continue
    }
    const p = JOB_PAREN.exec(line)
    if (p && ciStatusOf(p[1]) !== 'unknown') {
      jobs.push({ name: p[5]!, status: ciStatusOf(p[1]), stage: p[4] ?? stage, duration: p[3] ? `${p[2] ?? ''}${p[3]}`.trim() : undefined })
    }
  }
  if (!status && jobs.length === 0) return null
  return { id, status: status ?? rollup(jobs), ref, duration, url, jobs }
}

const parseCiList = (lines: string[]): GlabPipeline[] => {
  const out: GlabPipeline[] = []
  for (const line of lines) {
    const full = /^\((\w+)\)\s*•\s*#(\d+)\s+\(#?(\d+)\)\s+(\S+)\s+\(([^)]*)\)\s*$/.exec(line)
    if (full) {
      out.push({ id: full[2], status: ciStatusOf(full[1]), ref: full[4], duration: full[5], jobs: [] })
      continue
    }
    const m = /^\((\w+)\)\s*•\s*#(\d+)\s*\(#?(\d+)\)\s*\(([^)]*)\)/.exec(line)
    if (m) out.push({ id: m[2], status: ciStatusOf(m[1]), ref: m[4], jobs: [] })
  }
  return out
}

export const parseGlab = (output: string, command = ''): GlabResult | null => {
  const text = stripAnsi(output).replace(/\r\n?/g, '\n').trim()
  if (text === '') return null
  if (text.startsWith('{') || text.startsWith('[')) return parseJson(text)
  const lines = text.split('\n')
  if (/\bmr\b/.test(command) || /^title:\t/m.test(text) || /^!\d+\t/m.test(text)) {
    const view = parseMrView(lines)
    if (view) return { kind: 'mr', mrs: [view] }
    const list = parseMrList(lines)
    if (list.length > 0) return { kind: 'mr', mrs: list }
    if (/\bmr\b/.test(command)) return null
  }
  const list = /^Showing \d+ pipelines?\b/m.test(text) || /^State\tIID\tRef/m.test(text) || /\bci list\b/.test(command) ? parseCiList(lines) : []
  if (list.length > 0) return { kind: 'ci', pipelines: list }
  const ci = parseCi(lines)
  return ci ? { kind: 'ci', pipelines: [ci] } : null
}

export const isGlabCommand = (command: string): boolean => /(^|[\s;&|(])glab\s+(mr|ci|api|pipeline)\b/.test(command)
