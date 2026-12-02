import type { RenderNode } from 'claude-code'

import type { RenderCtx } from '../contracts'
import { browserLabel, browserRunText, isBrowserTool } from '../dev/browser'
import { describeShell, programsOf } from '../dev/describeShell'
import { classifyError, errorShort } from '../dev/errors'
import type { ErrorKind } from '../dev/errors'
import { failureLine } from '../dev/failure'
import { placesOf, shortenPaths, shortPath, stripShellPrefix } from '../dev/places'
import type { Places, PlacesLike } from '../dev/places'
import { dangerOf, isReadOnlyCommand } from '../dev/shell'
import { failureRow, quietShellResult, shellTokens } from './toolrows'
import type { ToolStyle } from './toolrows'
import { mutedProps, tint } from './style'
import { strWidth } from './width'

export { promptBubble } from './prompt'
export type { PromptStyle } from './prompt'
export type { ToolStyle } from './toolrows'

export type ToolCallLike = {
  tool: string
  input: unknown
  isRunning: boolean
  isErrored: boolean
  isInterrupted: boolean
  output?: unknown
}

export type SegKind = 'verb' | 'command' | 'path' | 'plain' | 'cwd'

export type Seg = { text: string; kind: SegKind }

export type LabelMode = 'full' | 'quiet'

type ToolInfo = { label?: string; tally?: readonly [verb: string, noun: string] }

const SHELL: ToolInfo = { label: 'Ran', tally: ['ran', 'command'] }
const EDIT: ToolInfo = { label: 'Edited', tally: ['edited', 'file'] }
const FIND: ToolInfo = { tally: ['searched', 'pattern'] }
const TODO: ToolInfo = { tally: ['updated', 'task list'] }
const DELEGATE: ToolInfo = { label: 'Delegated', tally: ['delegated', 'task'] }

const TOOL_INFO: Record<string, ToolInfo> = {
  Bash: SHELL,
  PowerShell: SHELL,
  Read: { label: 'Read', tally: ['read', 'file'] },
  Write: { ...EDIT, label: 'Wrote' },
  Edit: EDIT,
  MultiEdit: EDIT,
  NotebookEdit: EDIT,
  Grep: { ...FIND, label: 'Searched' },
  Glob: { ...FIND, label: 'Listed' },
  LS: { ...FIND, label: 'Listed' },
  WebFetch: { label: 'Fetched', tally: ['fetched', 'page'] },
  WebSearch: { label: 'Searched the web for', tally: ['searched the web', 'time'] },
  Agent: DELEGATE,
  Task: DELEGATE,
  Skill: { label: 'Loaded skill', tally: ['loaded', 'skill'] },
  TodoWrite: TODO,
  TaskCreate: TODO,
  TaskUpdate: TODO,
}

export const TARGETS = ['command', 'file_path', 'notebook_path', 'path', 'pattern', 'url', 'query', 'description', 'skill', 'prompt'] as const

const PATH_FIELDS = new Set(['file_path', 'notebook_path', 'path'])

export const mcpName = (tool: string): string | null => {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool)
  if (!m) return null
  return `${m[1]!.replace(/^plugin_[^_]+_/, '').replace(/_/g, '-')} ${m[2]!.replace(/_/g, ' ')}`
}

const pluralize = (noun: string, n: number): string => {
  if (n === 1) return noun
  if (/(s|x|ch|sh)$/.test(noun)) return `${noun}es`
  if (/[^aeiou]y$/.test(noun)) return `${noun.slice(0, -1)}ies`
  return `${noun}s`
}

export const LEGACY_TOOLS: ReadonlySet<string> = new Set(['Grep', 'Glob', 'LS', 'MultiEdit', 'Task'])

type SummaryCall = { tool: string; input?: unknown; isErrored?: boolean }

type Tally = { verb: string; noun: string; count: number }

type Bucket = Tally | { browsing: SummaryCall[] }

const tallyFor = (tool: string): [string, string] => {
  const known = TOOL_INFO[tool]?.tally
  return known ? [known[0], known[1]] : ['used', mcpName(tool) ?? tool]
}

export const groupSummary = (calls: readonly SummaryCall[]): string => {
  const buckets: Bucket[] = []
  const byKey = new Map<string, Tally>()
  for (const call of calls) {
    const tail = buckets[buckets.length - 1]
    if (isBrowserTool(call.tool)) {
      if (tail && 'browsing' in tail) tail.browsing.push(call)
      else buckets.push({ browsing: [call] })
      continue
    }
    const [verb, noun] = tallyFor(call.tool)
    const key = `${verb}|${noun}`
    const seen = byKey.get(key)
    if (seen) seen.count++
    else {
      const tally = { verb, noun, count: 1 }
      byKey.set(key, tally)
      buckets.push(tally)
    }
  }
  const parts = buckets.map(b => ('browsing' in b ? browserRunText(b.browsing).replace(/^Browsed/, 'browsed') : `${b.verb} ${b.count} ${pluralize(b.noun, b.count)}`))
  const joined = parts.join(', ')
  return joined.slice(0, 1).toUpperCase() + joined.slice(1)
}

const field = (input: unknown, keys: readonly string[]): { key: string; value: string } | undefined => {
  if (input === null || typeof input !== 'object') return undefined
  for (const k of keys) {
    const v = (input as Record<string, unknown>)[k]
    if (typeof v === 'string' && v.trim() !== '') return { key: k, value: v }
  }
  return undefined
}

const one = (input: unknown, key: string): string | undefined => field(input, [key])?.value

const raw = (input: unknown, key: string): unknown => (input !== null && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined)

const num = (input: unknown, key: string): number | undefined => {
  const v = input !== null && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

const firstLine = (raw: string): { head: string; more: string } => {
  const lines = raw.trim().split('\n')
  const extra = lines.length - 1
  return { head: lines[0]!.trim(), more: extra > 0 ? ` (+${extra} more line${extra === 1 ? '' : 's'})` : '' }
}

const isShellTool = (tool: string): boolean => tool === 'Bash' || tool === 'PowerShell'

const verbOf = (tool: string): string => {
  const label = TOOL_INFO[tool]?.label
  if (label !== undefined) return label
  const mcp = mcpName(tool)
  return mcp === null ? tool : `Used ${mcp}`
}

const withMarker = (segs: Seg[], more: string): Seg[] => (more === '' ? segs : [...segs, { text: more, kind: 'plain' }])

const cwdSeg = (cwd: string | null, places: Places): Seg[] => {
  if (cwd === null) return []
  const shown = shortPath(cwd, places)
  return shown === '.' ? [] : [{ text: ` in ${shown}`, kind: 'cwd' }]
}

const withMarkerAt = (segs: Seg[], extra: Seg[], more: string): Seg[] => withMarker([...segs, ...extra], more)

const quietShellSegs = (call: ToolCallLike, places: Places): Seg[] => {
  const raw = one(call.input, 'command') ?? ''
  const { command, cwd } = stripShellPrefix(raw, places, c => dangerOf(c).length > 0)
  const where = cwdSeg(cwd, places)
  const plain = call.tool === 'Bash' ? describeShell(command, places) : undefined
  if (plain !== undefined) {
    return [...splitVerb(plain), ...where]
  }
  const description = one(call.input, 'description')
  if (description === undefined) return fullShellSegs(raw, places)
  const programs = call.tool === 'Bash' ? programsOf(command) : []
  const d = firstLine(description)
  return withMarkerAt([{ text: programs.length > 0 ? `${d.head} · ${programs.join(', ')}` : d.head, kind: 'plain' }], where, d.more)
}

const fullShellSegs = (raw: string, places: Places): Seg[] => {
  const { command, cwd } = stripShellPrefix(raw, places, c => dangerOf(c).length > 0)
  const c = firstLine(command)
  return withMarkerAt([{ text: 'Ran', kind: 'verb' }, { text: ` ${shortenPaths(c.head, places)}`, kind: 'command' }], cwdSeg(cwd, places), c.more)
}

const splitVerb = (text: string): Seg[] => {
  const gap = text.indexOf(' ')
  if (gap < 0) return [{ text, kind: 'verb' }]
  return [{ text: text.slice(0, gap), kind: 'verb' }, { text: text.slice(gap), kind: 'plain' }]
}

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

const duration = (seconds: number): string => {
  if (seconds < 90) return `${Math.round(seconds)}s`
  if (seconds < 5400) return `${Math.round(seconds / 60)}m`
  return `${Math.round(seconds / 3600)}h`
}

const LSP_VERBS: Record<string, string> = {
  goToDefinition: 'Found definition of',
  findReferences: 'Found references of',
  hover: 'Hovered',
  goToImplementation: 'Found implementation of',
  prepareCallHierarchy: 'Prepared call hierarchy of',
  incomingCalls: 'Found callers of',
  outgoingCalls: 'Found callees of',
}

const statusWord = (s: string | undefined): string => (s === 'in_progress' ? 'in progress' : s ?? 'updated')

type Describe = (input: unknown, places: Places) => Seg[]

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

const taskLine = (rest: string): Seg[] => [{ text: 'Task:', kind: 'verb' }, { text: ` ${rest}`, kind: 'plain' }]

const lspSegs: Describe = (input, places) => {
  const op = one(input, 'operation') ?? ''
  const path = one(input, 'filePath')
  if (op === 'workspaceSymbol') return splitVerb(`Searched symbols for "${clip(one(input, 'query') ?? '', 40)}"`)
  if (path === undefined) return splitVerb(LSP_VERBS[op] ?? 'Queried language server')
  const file = shortPath(path, places)
  if (op === 'documentSymbol') return [{ text: 'Listed', kind: 'verb' }, { text: ' symbols in ', kind: 'plain' }, { text: file, kind: 'path' }]
  const line = num(input, 'line')
  const col = num(input, 'character')
  const pos = line === undefined ? '' : col === undefined ? `:${line}` : `:${line}:${col}`
  const [head, ...tailWords] = (LSP_VERBS[op] ?? 'Queried').split(' ')
  return [{ text: head!, kind: 'verb' }, { text: `${tailWords.length > 0 ? ' ' : ''}${tailWords.join(' ')} `, kind: 'plain' }, { text: file + pos, kind: 'path' }]
}

const SPECIAL: Record<string, Describe> = {
  LSP: lspSegs,
  Monitor: input => {
    const ms = num(input, 'timeout_ms')
    return splitVerb(`Watching ${clip(one(input, 'description') ?? 'a process', 60)}${ms === undefined ? '' : ` for up to ${duration(ms / 1000)}`}`)
  },
  EnterWorktree: input => splitVerb(`Entered worktree ${clip(one(input, 'name') ?? one(input, 'path') ?? '', 40)}`.trimEnd()),
  ExitWorktree: input => splitVerb(one(input, 'action') === 'remove' ? 'Left worktree (removed)' : 'Left worktree'),
  ToolSearch: input => {
    const q = one(input, 'query') ?? ''
    if (!q.startsWith('select:')) return splitVerb(`Searched tools for "${clip(q, 40)}"`)
    return splitVerb(`Loaded ${plural(q.slice(7).split(',').filter(x => x.trim() !== '').length, 'tool')}`)
  },
  CronCreate: input => splitVerb(`Scheduled ${one(input, 'cron') ?? 'a prompt'}${raw(input, 'recurring') === false ? ' once' : ''}`),
  ScheduleWakeup: input => {
    if (raw(input, 'stop') === true) return splitVerb('Stopped wakeup loop')
    const secs = num(input, 'delaySeconds')
    const why = one(input, 'reason')
    return splitVerb(`Scheduled wakeup${secs === undefined ? '' : ` in ${duration(secs)}`}${why === undefined ? '' : ` · ${clip(why, 50)}`}`)
  },
  TaskCreate: input => taskLine(`${clip(one(input, 'subject') ?? 'new', 60)} → pending`),
  TaskUpdate: input => {
    const id = one(input, 'taskId')
    const name = one(input, 'subject') ?? (id === undefined ? 'task' : `#${id}`)
    return taskLine(`${clip(name, 60)} → ${statusWord(one(input, 'status'))}`)
  },
  TaskStop: input => taskLine(`${one(input, 'task_id') ?? one(input, 'shell_id') ?? 'task'} → stopped`),
  SendMessage: input => {
    const to = raw(input, 'to')
    return splitVerb(`Messaged ${typeof to === 'string' && to.trim() !== '' ? clip(to, 40) : 'agent'}`)
  },
  ListAgents: () => splitVerb('Listed agents'),
  Workflow: input => splitVerb(`Ran workflow ${clip(one(input, 'name') ?? one(input, 'title') ?? one(input, 'scriptPath') ?? '', 50)}`.trimEnd()),
  AskUserQuestion: input => {
    const qs = raw(input, 'questions')
    return splitVerb(`Asked ${plural(Array.isArray(qs) ? qs.length : 1, 'question')}`)
  },
  ExitPlanMode: () => splitVerb('Proposed a plan'),
  EnterPlanMode: () => splitVerb('Entered plan mode'),
  PushNotification: input => {
    const msg = one(input, 'message')
    return splitVerb(`Sent notification${msg === undefined ? '' : `: ${clip(msg, 50)}`}`)
  },
  RemoteTrigger: input => splitVerb(`Remote trigger ${one(input, 'action') ?? 'call'}`),
  Artifact: input => {
    const action = one(input, 'action')
    return splitVerb(action === undefined || action === 'publish' ? 'Published artifact' : `Artifact ${action}`)
  },
  StructuredOutput: () => splitVerb('Returned structured output'),
}

const toolSegs = (tool: string, input: unknown, places: Places): Seg[] | null => SPECIAL[tool]?.(input, places) ?? null

export const callSegments = (call: { tool: string; input: unknown }, placesIn: PlacesLike, mode: LabelMode = 'full'): Seg[] => {
  const places = placesOf(placesIn)
  const { tool, input } = call
  if (isShellTool(tool)) {
    if (mode === 'quiet') return quietShellSegs(call as ToolCallLike, places)
    const command = one(input, 'command')
    return command === undefined ? [{ text: verbOf(tool), kind: 'verb' }] : fullShellSegs(command, places)
  }
  const browser = browserLabel(tool, input)
  if (browser !== null) return splitVerb(browser)
  const special = toolSegs(tool, input, places)
  if (special !== null) return special
  const verb: Seg = { text: verbOf(tool), kind: 'verb' }
  if (tool.startsWith('mcp__')) return [verb]
  if (tool === 'Grep') {
    const pattern = one(input, 'pattern')
    const path = one(input, 'path')
    if (pattern !== undefined) {
      const p = firstLine(pattern)
      return withMarker([verb, { text: ` ${path === undefined ? '.' : shortPath(path, places)}`, kind: 'path' }, { text: ` for "${p.head}"`, kind: 'plain' }], p.more)
    }
  }
  if (tool === 'Read') {
    const path = field(input, ['file_path', 'path'])
    const offset = num(input, 'offset')
    const limit = num(input, 'limit')
    if (path !== undefined && (offset !== undefined || limit !== undefined)) {
      const from = offset ?? 1
      const range = limit !== undefined ? ` lines ${from}–${from + limit - 1}` : ` from line ${from}`
      return [verb, { text: ` ${shortPath(path.value, places)}`, kind: 'path' }, { text: range, kind: 'plain' }]
    }
  }
  const hit = field(input, tool === 'Skill' ? ['skill', ...TARGETS] : TARGETS)
  if (hit === undefined) return [verb]
  const t = firstLine(hit.value)
  const isPath = PATH_FIELDS.has(hit.key)
  const segs: Seg[] = [verb, { text: ` ${isPath ? shortPath(t.head, places) : t.head}`, kind: isPath ? 'path' : 'plain' }]
  const args = tool === 'Skill' ? one(input, 'args') : undefined
  if (args !== undefined) segs.push({ text: ` ${firstLine(args).head}`, kind: 'plain' })
  return withMarker(segs, t.more)
}

export const segsText = (segs: readonly Seg[]): string => segs.map(s => s.text).join('')

export const callLabel = (call: { tool: string; input: unknown }, places: PlacesLike, mode: LabelMode = 'full'): string =>
  segsText(callSegments(call, places, mode))

export const callTarget = (input: unknown, places: PlacesLike): string | undefined => {
  const hit = field(input, TARGETS)
  if (hit === undefined) return undefined
  const p = placesOf(places)
  const t = firstLine(hit.value)
  return (PATH_FIELDS.has(hit.key) ? shortPath(t.head, p) : t.head) + t.more
}

type Status = { color: string; glyph: string; suffix: 'failed' | 'interrupted' | null }

const statusOf = (ctx: RenderCtx, failed: boolean, running: boolean, interrupted: boolean): Status => {
  const t = ctx.theme.tokens
  if (failed) return { color: t.danger, glyph: '●', suffix: 'failed' }
  if (running) return { color: t.accent, glyph: '◌', suffix: null }
  if (interrupted) return { color: t.muted, glyph: '○', suffix: 'interrupted' }
  return { color: t.success, glyph: '●', suffix: null }
}

type Role = 'verb' | 'plain' | 'path' | 'cmd' | 'flag' | 'string'

export type ErrorGlyphs = Record<ErrorKind, string>

const isDim = (style: ToolStyle): boolean => style === 'chat' || style === 'tree-dim'

const roleProps = (ctx: RenderCtx, style: ToolStyle, role: Role): Record<string, unknown> => {
  const t = ctx.theme.tokens
  const dim = isDim(style)
  const bold = style === 'tree-bold' || (style === 'classic' && role === 'verb')
  const out: Record<string, unknown> = bold ? { bold: true } : {}
  if (style === 'rail' && !ctx.theme.isMono) return { ...out, color: role === 'verb' ? t.text : t.muted }
  if (role === 'path') return { ...out, ...tint(ctx, t.path) }
  if (role === 'cmd') return { ...out, ...tint(ctx, t.accent) }
  if (role === 'string') return { ...out, ...tint(ctx, t.success) }
  if (role === 'flag') return { ...out, ...(ctx.theme.isMono ? { dimColor: true } : { color: t.muted }) }
  if (ctx.theme.isMono) return dim ? { ...out, dimColor: true } : out
  return { ...out, color: dim ? t.muted : t.text }
}

const segNodes = (seg: Seg, ctx: RenderCtx, style: ToolStyle): RenderNode => {
  const { Text } = ctx.el
  if (seg.kind === 'command') {
    return (
      <Text>
        {shellTokens(seg.text).map(tok => <Text {...roleProps(ctx, style, tok.role)}>{tok.text}</Text>)}
      </Text>
    )
  }
  return <Text {...roleProps(ctx, style, seg.kind === 'verb' ? 'verb' : seg.kind === 'path' ? 'path' : seg.kind === 'cwd' ? 'flag' : 'plain')}>{seg.text}</Text>
}

const GLYPHS: ErrorGlyphs = {
  rejected: '⊘',
  hook: '◈',
  permission: '⊘',
  'not-found': '∅',
  timeout: '◷',
  exit: '×',
  network: '×',
  test: '×',
  'edit-mismatch': '×',
  other: '×',
}

export type Chip = { text: string; props: Record<string, unknown> }

export const chipOf = (kind: ErrorKind, ctx: RenderCtx, short?: string): Chip => {
  const t = ctx.theme.tokens
  const text = `${GLYPHS[kind]} ${short ?? errorShort(kind)}`
  if (ctx.theme.isMono) return { text, props: kind === 'rejected' || kind === 'not-found' ? { dimColor: true } : {} }
  if (kind === 'rejected') return { text, props: { color: t.muted } }
  if (kind === 'not-found') return { text, props: { color: t.danger, dimColor: true } }
  if (kind === 'hook' || kind === 'permission' || kind === 'timeout') return { text, props: { color: t.warning } }
  return { text, props: { color: t.danger } }
}

export const errorChip = (kind: ErrorKind, ctx: RenderCtx, short?: string): RenderNode => {
  const { Text } = ctx.el
  const c = chipOf(kind, ctx, short)
  return <Text {...c.props}>{c.text}</Text>
}

export const failureKind = (call: { tool: string; output?: unknown }): ErrorKind => classifyError(call.tool, call.output).kind

const failureChipRow = (call: ToolCallLike, ctx: RenderCtx, toolStyle: ToolStyle): RenderNode | null => {
  const { Box, Text } = ctx.el
  const cls = classifyError(call.tool, call.output)
  const f = failureLine(call.output)
  if (cls.kind === 'other') return f === null ? null : failureRow(f, ctx, toolStyle)
  const chat = toolStyle === 'chat'
  const detail = cls.kind === 'rejected' || f === null ? null : f.text
  return (
    <Box flexDirection="row" width="100%" justifyContent={chat ? 'flex-end' : 'flex-start'}>
      <Text wrap="truncate-end">
        {chat ? null : <Text {...mutedProps(ctx)}>{toolStyle === 'rail' ? '  │   ' : '  ⎿ '}</Text>}
        {errorChip(cls.kind, ctx, cls.short)}
        {detail === null ? null : <Text {...mutedProps(ctx)}>{` ${detail}`}</Text>}
      </Text>
    </Box>
  )
}

const frame = (ctx: RenderCtx, style: ToolStyle, status: Status, segs: readonly Seg[], tail: readonly Seg[] = [], chip: Chip | null = null): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const suffix = chip !== null ? <Text {...chip.props}>{` ${chip.text}`}</Text> : status.suffix === null ? null : <Text {...(status.suffix === 'failed' ? tint(ctx, t.danger) : roleProps(ctx, 'chat', 'plain'))}>{` ${status.suffix}`}</Text>
  const plain = segsText(segs) + segsText(tail) + (chip !== null ? ` ${chip.text}` : status.suffix === null ? '' : ` ${status.suffix}`)
  const label = (
    <Text wrap="truncate-end">
      {segs.map(s => segNodes(s, ctx, style))}
      {tail.map(s => segNodes(s, ctx, style))}
      {suffix}
    </Text>
  )
  const dot = <Text {...tint(ctx, status.color)}>{status.glyph}</Text>
  if (style === 'chat') {
    const cap = Math.max(20, Math.floor(ctx.columns * 0.6))
    const w = Math.min(strWidth(plain) + 2, cap)
    return (
      <Box flexDirection="row" justifyContent="flex-end" width="100%">
        <Box width={w} flexDirection="row" justifyContent="flex-end">
          {label}
          <Text> </Text>
          {dot}
        </Box>
      </Box>
    )
  }
  if (style === 'rail') {
    const glyph = status.color === t.success && status.glyph === '●' ? '✓' : status.color === t.danger && status.glyph === '●' ? '×' : status.glyph
    return (
      <Box flexDirection="row">
        <Box width={4} flexShrink={0}>
          <Text {...tint(ctx, t.border)}>{'  │ '}</Text>
        </Box>
        <Box width={2} flexShrink={0}>
          <Text {...tint(ctx, status.color)}>{glyph}</Text>
        </Box>
        {label}
      </Box>
    )
  }
  if (style === 'classic') {
    return (
      <Box flexDirection="row">
        <Box width={2} flexShrink={0}>
          {dot}
        </Box>
        {label}
      </Box>
    )
  }
  return (
    <Box flexDirection="row">
      <Box width={4} flexShrink={0}>
        <Text {...tint(ctx, status.color)}>{'  ⎿ '}</Text>
      </Box>
      {label}
    </Box>
  )
}

export const toolCallRow = (call: ToolCallLike, ctx: RenderCtx, places: PlacesLike, toolStyle: ToolStyle = 'chat', mode: LabelMode = 'full'): RenderNode => {
  const desc = toolStyle === 'rail' && isShellTool(call.tool) ? one(call.input, 'description') : undefined
  const segs: Seg[] = desc ? [{ text: desc, kind: 'verb' }] : callSegments(call, places, mode)
  const status = statusOf(ctx, call.isErrored, call.isRunning, call.isInterrupted)
  if (!call.isErrored || call.output === undefined) return frame(ctx, toolStyle, status, segs)
  const cls = classifyError(call.tool, call.output)
  if (cls.kind === 'other') return frame(ctx, toolStyle, status, segs)
  const chip = chipOf(cls.kind, ctx, cls.short)
  const t = ctx.theme.tokens
  const color = cls.kind === 'rejected' ? t.muted : cls.kind === 'hook' || cls.kind === 'permission' || cls.kind === 'timeout' ? t.warning : t.danger
  return frame(ctx, toolStyle, { color, glyph: cls.kind === 'rejected' ? '○' : '●', suffix: null }, segs, [], chip)
}

export const toolGroupRow = (calls: readonly ToolCallLike[], isActive: boolean, ctx: RenderCtx, places: PlacesLike, toolStyle: ToolStyle = 'chat'): RenderNode => {
  const p = placesOf(places)
  const failed = calls.filter(c => c.isErrored).length
  const running = isActive && calls.some(c => c.isRunning)
  const interrupted = failed === 0 && !running && calls.some(c => c.isInterrupted)
  const last = calls[calls.length - 1]
  const lastTarget = last && !last.tool.startsWith('mcp__') ? callTarget(last.input, p) : undefined
  const segs: Seg[] = [{ text: groupSummary(calls), kind: 'verb' }]
  const tail: Seg[] = []
  if (failed > 0) tail.push({ text: ` · ${failed} failed`, kind: 'plain' })
  const lastDesc = last ? one(last.input, 'description') : undefined
  if (toolStyle === 'rail') {
    if (lastDesc) tail.push({ text: ` · ${lastDesc}`, kind: 'plain' })
  } else if (lastTarget !== undefined) tail.push({ text: ` · last: ${lastTarget}`, kind: 'plain' })
  const status = { ...statusOf(ctx, failed > 0, running, interrupted), suffix: null }
  return frame(ctx, toolStyle, status, segs, tail)
}

export const quietGroup = (calls: readonly ToolCallLike[], isActive: boolean, ctx: RenderCtx, places: PlacesLike, toolStyle: ToolStyle = 'chat'): RenderNode => {
  const { Box } = ctx.el
  const failed = calls.filter(c => c.isErrored)
  const running = isActive && calls.some(c => c.isRunning)
  const labelled: Seg[][] = []
  for (let i = 0; i < calls.length; ) {
    let j = i
    while (j < calls.length && isBrowserTool(calls[j]!.tool)) j++
    if (j - i >= 2) {
      const run = calls.slice(i, j)
      const text = browserRunText(run, true)
      const at = text.indexOf(' ')
      labelled.push([{ text: text.slice(0, at), kind: 'verb' }, { text: text.slice(at), kind: 'plain' }])
      i = j
    } else {
      labelled.push(callSegments(calls[i]!, places, 'quiet'))
      i++
    }
  }
  const kept = labelled.filter((s, i) => i === 0 || segsText(s) !== segsText(labelled[i - 1]!))
  const segs: Seg[] = []
  kept.forEach((s, i) => {
    if (i > 0) segs.push({ text: ' · ', kind: 'plain' })
    segs.push(...s)
  })
  const allDeclined = failed.length > 0 && failed.every(c => c.output !== undefined && failureKind(c) === 'rejected')
  const row = frame(ctx, toolStyle, allDeclined ? { color: ctx.theme.tokens.muted, glyph: '○', suffix: null } : statusOf(ctx, failed.length > 0, running, false), segs)
  const failures = failed.flatMap(c => {
    const r = failureChipRow(c, ctx, toolStyle)
    return r === null ? [] : [r]
  })
  const results = calls.flatMap(c => {
    const command = isShellTool(c.tool) ? one(c.input, 'command') : undefined
    if (command === undefined || c.isErrored || c.output === undefined || isReadOnlyCommand(command)) return []
    const r = quietShellResult(c.output, ctx)
    return r === null ? [] : [r]
  })
  if (failures.length === 0 && results.length === 0) return row
  return (
    <Box flexDirection="column">
      {row}
      {failures}
      {results}
    </Box>
  )
}
