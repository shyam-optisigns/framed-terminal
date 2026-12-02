import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement, RenderNode, RenderSurface } from 'claude-code'

import type { Block, RenderCtx, RenderStyle } from './contracts'
import { DEFAULT_STYLE } from './contracts'
import { failureLine, homeFrom, shortPath, clockText, endedAt, matchNote, promptKey, sentAt, withRecord, compactTokens, contextAlerts, dangerOf, detectTerminal, errorHeadline, exportHtml, formatDuration, limitLabel, meter, parseBranchStatus, parseHttpResponse, parseStackTrace, parseTestOutput, quietSummary, removeBookmark, resetCountdown, searchTranscript, setupReport, stripAnsi, summarizeTurn, toggleBookmark } from './dev'
import type { Bookmark, BranchStatus, TermEnv, TestSummary } from './dev'
import { drawDiagram, drawGraphic } from './diagram'
import { DEMO, HELP, HINT } from './help'
import { parse } from './parse'
import { copyReplyButton, copyReplyRule, isNarration, jsonOutputCard, renderBlocks, renderReply, renderSummary } from './render'
import { band, dangerRow, httpCard, outline, paneFrame, sectionHeader, stackCard, testCard, themeGallery, themePicker, turnFooter } from './render/devcards'
import type { OutlineFile, OutlineTurn } from './render/devcards'
import { renderLinear } from './render/linear'
import { parseRemote, type RepoRefs } from './render/refs'
import { searchPane } from './render/searchPane'
import { editDiffCard, expandedShell, failureRow, quietRow, quietShellResult, resultDiffCard, writeCard } from './render/toolrows'
import { quietGroup, toolCallRow, toolGroupRow } from './render/toolgroup'
import type { ToolStyle } from './render/toolgroup'
import { clockSuffix, promptBubble } from './render/prompt'
import type { PromptStyle } from './render/prompt'
import { onAgentResult, onSpawn, onSpawned, onTaskNotification, onToolCall, summarize as summarizeAgents } from './dev/agents'
import type { AgentRun } from './dev/agents'
import { agentCard, agentsChip, agentsPane, taskNotificationRow } from './render/agents'
import { burnRate, costBurn, costRateText, burnChipData, pushSample } from './dev/burn'
import type { CostSample, UsageSample } from './dev/burn'
import { accumulateChanges } from './dev/changes'
import type { TurnChange } from './dev/changes'
import { compactInstructions, compactKept, compactNoticeText } from './dev/compact'
import { lumenModeBadge, nextSuggestions, promptTail, sessionReport, spinnerSuffix, statusText } from './dev/session'
import { changesCard } from './render/cockpit'
import { bgTaskBadge, deltaChip, glabCard, monitorBadge, notebookCellCard, planCard, taskRow, todoCard, typecheckCard, webFetchCard } from './render/toolcards'
import { isGlabCommand, parseGlab } from './dev/glab'
import { parseTypecheck } from './dev/typecheck'
import { testDelta } from './dev/testDelta'
import { PRESETS, PRESET_NAMES, overridesFromOptions, resolveTheme } from './theme'
import type { ResolvedTheme } from './theme'

const PANE = 'lumen-outline'
const SEARCH = 'lumen-search'
const AGENTS = 'lumen-agents'
const THEMES = 'lumen-themes'

const agentsHidden = atom({ plugin: 'lumen-framed', key: 'agentsHidden' } as const, false)
const bandHidden = atom({ plugin: 'lumen-framed', key: 'bandHidden' } as const, false)
const expanded = atom({ plugin: 'lumen-framed', key: 'expanded' } as const, [] as string[])
const git = atom({ plugin: 'lumen-framed', key: 'git' } as const, null as BranchStatus | null)
const files = atom({ plugin: 'lumen-framed', key: 'files' } as const, [] as OutlineFile[])
const searchQuery = atom({ plugin: 'lumen-framed', key: 'searchQuery' } as const, '')
const bookmarks = atom({ plugin: 'lumen-framed', key: 'bookmarks' } as const, [] as Bookmark[])
const promptLog = atom({ plugin: 'lumen-framed', key: 'promptLog' } as const, [] as { text: string; at: number }[])
const turnLog = atom({ plugin: 'lumen-framed', key: 'turnLog' } as const, [] as { durationMs: number; at: number }[])
const agents = atom({ plugin: 'lumen-framed', key: 'agents' } as const, [] as unknown[])
const notice = atom({ plugin: 'lumen-framed', key: 'notice' } as const, null as { text: string; level: 'success' | 'warning' | 'danger'; until: number } | null)
const turnNotes = atom({ plugin: 'lumen-framed', key: 'turnNotes' } as const, [] as { durationMs: number; summary: string; changes?: TurnChange[] }[])

type TurnAcc = { edits: Map<string, { added: number; removed: number }>; commands: { command: string; isError: boolean }[]; tests: TestSummary | null; costAtStart: number | null }

const lineCount = (text: unknown): number => (typeof text === 'string' && text.length > 0 ? text.split('\n').length : 0)

const editStats = (tool: string, input: Record<string, unknown>): { added: number; removed: number } | null => {
  if (tool === 'Edit') return { added: lineCount(input.new_string), removed: lineCount(input.old_string) }
  if (tool === 'Write') return { added: lineCount(input.content), removed: 0 }
  if (tool === 'MultiEdit' && Array.isArray(input.edits)) {
    let added = 0
    let removed = 0
    for (const one of input.edits as Record<string, unknown>[]) {
      added += lineCount(one.new_string)
      removed += lineCount(one.old_string)
    }
    return { added, removed }
  }
  return null
}

const outputText = (output: unknown): string => {
  if (typeof output === 'string') return output
  if (output && typeof output === 'object') {
    const o = output as Record<string, unknown>
    const parts = [o.stdout, o.stderr, o.output, o.text].filter((v): v is string => typeof v === 'string')
    if (parts.length > 0) return parts.join('\n')
  }
  return ''
}

const codeBlocksOf = (blocks: readonly Block[]): string[] => {
  const out: string[] = []
  const walk = (list: readonly Block[]) => {
    for (const b of list) {
      if (b.type === 'code') out.push(b.value)
      else if (b.type === 'quote' || b.type === 'alert' || b.type === 'details') walk(b.children)
      else if (b.type === 'list') for (const item of b.items) walk(item.children)
    }
  }
  walk(blocks)
  return out
}

/** Every row the mod draws starts two columns in, so all left edges line up off the window edge. */
const LEFT_INSET = 2
const asElement = (node: RenderNode, ctx: RenderCtx): RenderElement => {
  const { Box, Text } = ctx.el
  return (
    <Box flexDirection="column" paddingX={LEFT_INSET}>
      {typeof node === 'string' ? <Text>{node}</Text> : node}
    </Box>
  )
}

const usableWidth = (viewport?: { columns?: number }): number => {
  const total = viewport?.columns ?? 100
  return total - 6 < 20 ? 20 : total - 6
}

let theme: ResolvedTheme = resolveTheme({ name: '', env: {} })
let lastPercent = 0
let turnStart = 0
let acc: TurnAcc = { edits: new Map(), commands: [], tests: null, costAtStart: null }
let isLinear = false
let usageSamples: UsageSample[] = []
let costSamples: CostSample[] = []
let turnChanges: TurnChange[] = []
let sessionChanges: TurnChange[] = []
let turnStats = { startedAt: 0, steps: 0, tools: 0, costAtStart: 0 }
let lastError: string | undefined
let sessionStartedAt = 0
const lastTestsByCommand = new Map<string, TestSummary>()
let turnCount = 0
let agentsRun = 0
let graphicsOn = true
let places = { root: '', home: '' }
let agentsOptionOff = false
let toolStyle: ToolStyle = 'rail'
let renderStyle: RenderStyle = DEFAULT_STYLE
let clockMode: 'off' | '24h' | '12h' = 'off'
const openCalls = new Set<string>()

const markExpanded = (id: string) => {
  openCalls.delete(id)
  openCalls.add(id)
  if (openCalls.size > 500) openCalls.delete(openCalls.values().next().value!)
}

const oneOf = <T extends string>(value: unknown, choices: readonly T[], otherwise: T): T => {
  const found = choices.find(c => c === value)
  return found ?? otherwise
}
let themeEnv: Parameters<typeof resolveTheme>[0]['env'] = {}
const callInputs = new Map<string, unknown>()

const rememberInput = (id: string, input: unknown) => {
  callInputs.delete(id)
  callInputs.set(id, input)
  if (callInputs.size > 300) callInputs.delete(callInputs.keys().next().value!)
}

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'Bash', 'WebFetch', 'WebSearch', 'LS'])


let themeOverrides: ReturnType<typeof overridesFromOptions> = {}

/** Picks framed or framed-light from the Warp theme in use, so fills always match the terminal background. */
async function warpPalette($: EngineInterface): Promise<string> {
  try {
    const home = await $.env.get('HOME')
    if (!home) return 'framed'
    const settings = await $.fs.read(`${home}/.warp/settings.toml`)
    const line = settings.split('\n').find(l => /^\s*theme\s*=/.test(l)) ?? ''
    const path = /path\s*=\s*"([^"]+)"/.exec(line)?.[1]
    if (path) {
      const file = path.startsWith('/') ? path : `${home}/.warp/themes/${path}`
      const yaml = await $.fs.read(file)
      return /^details:\s*lighter/m.test(yaml) ? 'framed-light' : 'framed'
    }
    return /light|day|dawn|latte/i.test(line) ? 'framed-light' : 'framed'
  } catch {
    return 'framed'
  }
}

const warpOrNamed = async ($: EngineInterface, name: string): Promise<string> => (name === '' || name === 'auto' ? warpPalette($) : name)

async function loadTheme($: EngineInterface, name: string) {
  const env = {
    NO_COLOR: await $.env.get('NO_COLOR'),
    FORCE_COLOR: await $.env.get('FORCE_COLOR'),
    COLORTERM: await $.env.get('COLORTERM'),
    TERM: await $.env.get('TERM'),
    TERM_PROGRAM: await $.env.get('TERM_PROGRAM'),
  }
  themeEnv = env
  theme = resolveTheme({ name, env, overrides: themeOverrides })
}

const copy = async ($: EngineInterface, text: string, surface?: RenderSurface) => {
  const result = await $.ui.copy({ text, surface })
  $.ui.toast(result.isCopied ? '⧉ Copied' : `✕ Copy failed: ${result.reason}`)
}

const ctxFor = async ($: EngineInterface, e: { surface: RenderSurface; component: string; requestId: string; viewport?: { columns?: number } }, columns = usableWidth(e.viewport)): Promise<RenderCtx> => {
  await refreshRefs($)
  const open = new Set(await read($, expanded))
  return {
    el: $.ui.resolve(e as Parameters<EngineInterface['ui']['resolve']>[0]),
    theme,
    columns,
    surface: e.surface,
    messageId: e.requestId,
    isStreaming: false,
    folded: open,
    onToggleFold: key => void update($, expanded, list => (list.includes(key) ? list.filter(k => k !== key) : [...list, key].slice(-500))),
    onCopy: text => void copy($, text, e.surface),
    drawDiagram,
    drawGraphic: graphicsOn && !isLinear
      ? (lang, source, cols) => {
          const raw = (PRESETS[theme.name] ?? theme).tokens
          return drawGraphic(lang, source, cols, e.surface, { series: [...raw.series], muted: raw.muted, text: raw.text, background: raw.background })
        }
      : undefined,
    isLinear,
    style: renderStyle,
    refs: repoRefs,
  }
}

const drawMarkdown = (text: string, ctx: RenderCtx, withCopy: boolean, reply?: { isFirstOfReply: boolean; isSummary?: boolean }): RenderElement | null => {
  const blocks = parse(text)
  if (blocks.length === 0) return null
  const { Box, Text } = ctx.el
  if (ctx.isLinear) return asElement(renderLinear(blocks, ctx), ctx)
  if (reply?.isSummary) return asElement(renderSummary(blocks, ctx), ctx)
  if (reply && toolStyle === 'tree-bold' && isNarration(blocks)) return <Text bold>{text.trim()}</Text>
  const body = reply ? renderReply(blocks, ctx, reply) : renderBlocks(blocks, ctx)
  const worthCopy = false && withCopy && renderStyle.copyButtons && copyReplyRule(blocks, text) !== null && text.length >= 400 && blocks.some(b => b.type === 'code' || b.type === 'table')
  if (!worthCopy) return asElement(body, ctx)
  return (
    <Box flexDirection="column">
      {body}
      {copyReplyButton(ctx, text)}
    </Box>
  )
}

const refreshGit = async ($: EngineInterface) => {
  const cwd = await $.session.cwd()
  const ran = await $.process.run(['git', '-C', cwd, 'status', '--porcelain=v2', '--branch'], { timeoutMs: 3000 }).catch(() => null)
  const status = ran && ran.exitCode === 0 ? parseBranchStatus(ran.stdout) : null
  await update($, git, () => status)
}

async function readRuns($: EngineInterface): Promise<AgentRun[]> {
  return (await read($, agents)) as AgentRun[]
}

async function updateRuns($: EngineInterface, change: (runs: AgentRun[]) => AgentRun[]) {
  await update($, agents, list => change(list as AgentRun[]) as unknown[])
}

async function agentsOff($: EngineInterface): Promise<boolean> {
  return agentsOptionOff || (await read($, agentsHidden))
}

async function switchTheme($: EngineInterface, name: string): Promise<string> {
  const result = await $.config.set({ key: `${$.plugin.name}.theme`, value: name })
  if (result.deny) return `Could not switch theme: ${result.deny}`
  await loadTheme($, name)
  $.ui.invalidate('ui.render')
  return `theme set to ${name}.`
}

async function pickTheme($: EngineInterface, name: string) {
  const text = await switchTheme($, name)
  await $.ui.close({ id: THEMES })
  $.ui.toast(`✓ ${text}`, { timeoutMs: 2500 })
}

async function showNotice($: EngineInterface, text: string, level: 'success' | 'warning' | 'danger') {
  const until = (await $.clock.now()) + 8000
  await update($, notice, () => ({ text, level, until }))
  $.clock.after(8100, () => void update($, notice, n => (n && n.until <= until ? null : n)))
}

async function firstDrawnAt($: EngineInterface, id: string): Promise<number> {
  const slot = { plugin: 'lumen-framed', key: 'drawn', id } as const
  const stored = (await $.state.get(slot)).value
  if (stored !== undefined) return stored
  const stamp = await $.clock.now()
  $.clock.after(0, () => void $.state.set(slot, stamp, { ifVersion: 0 }))
  return stamp
}

let repoRefs: RepoRefs | undefined
let refsRoot: string | undefined
let refLinksOn = true

async function refreshRefs($: EngineInterface) {
  if (!refLinksOn) {
    repoRefs = undefined
    return
  }
  try {
    const root = await $.session.root().catch(() => '') || (await $.session.cwd().catch(() => ''))
    if (root === refsRoot) return
    refsRoot = root
    repoRefs = undefined
    if (root === '') return
    const ran = await $.process.run(['git', '-C', root, 'remote', 'get-url', 'origin'], { timeoutMs: 2000 }).catch(() => null)
    const parsed = ran && ran.exitCode === 0 ? parseRemote(ran.stdout) : null
    if (refsRoot === root) repoRefs = parsed ?? undefined
  } catch {
    repoRefs = undefined
  }
}

async function refreshPlaces($: EngineInterface) {
  try {
    const root = await $.session.root().catch(() => '')
    const cwd = root ? root : await $.session.cwd().catch(() => '')
    const home = homeFrom({ HOME: (await $.env.get('HOME').catch(() => undefined)) ?? undefined, USERPROFILE: (await $.env.get('USERPROFILE').catch(() => undefined)) ?? undefined })
    places = { root: cwd, home }
  } catch {
    return
  }
}

async function termEnv($: EngineInterface): Promise<TermEnv> {
  const env: Record<string, string | undefined> = {
    TERM: await $.env.get('TERM'),
    TERM_PROGRAM: await $.env.get('TERM_PROGRAM'),
    TERM_PROGRAM_VERSION: await $.env.get('TERM_PROGRAM_VERSION'),
    COLORTERM: await $.env.get('COLORTERM'),
    NO_COLOR: await $.env.get('NO_COLOR'),
    FORCE_COLOR: await $.env.get('FORCE_COLOR'),
    TMUX: await $.env.get('TMUX'),
    STY: await $.env.get('STY'),
    KITTY_WINDOW_ID: await $.env.get('KITTY_WINDOW_ID'),
    GHOSTTY_RESOURCES_DIR: await $.env.get('GHOSTTY_RESOURCES_DIR'),
    WEZTERM_EXECUTABLE: await $.env.get('WEZTERM_EXECUTABLE'),
    ITERM_SESSION_ID: await $.env.get('ITERM_SESSION_ID'),
    WT_SESSION: await $.env.get('WT_SESSION'),
    VTE_VERSION: await $.env.get('VTE_VERSION'),
    KONSOLE_VERSION: await $.env.get('KONSOLE_VERSION'),
    ALACRITTY_WINDOW_ID: await $.env.get('ALACRITTY_WINDOW_ID'),
    SSH_CONNECTION: await $.env.get('SSH_CONNECTION'),
    SSH_TTY: await $.env.get('SSH_TTY'),
    LANG: await $.env.get('LANG'),
    LC_ALL: await $.env.get('LC_ALL'),
    CLAUDE_CODE_DISABLE_MOUSE: await $.env.get('CLAUDE_CODE_DISABLE_MOUSE'),
    VSCODE_PID: await $.env.get('VSCODE_PID'),
    WARP_IS_LOCAL_SHELL_SESSION: await $.env.get('WARP_IS_LOCAL_SHELL_SESSION'),
  }
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)) as TermEnv
}

const lastReplies = async ($: EngineInterface) => (await $.session.messages()).filter(m => m.role === 'assistant' && m.text.trim() !== '')

const nthLastCode = async ($: EngineInterface, n: number): Promise<string | null> => {
  const all: string[] = []
  for (const m of await lastReplies($)) all.push(...codeBlocksOf(parse(m.text)))
  return all[all.length - n] ?? null
}

const turnsOf = async ($: EngineInterface): Promise<{ turns: OutlineTurn[]; codeByTurn: Map<number, string[]> }> => {
  const turns: OutlineTurn[] = []
  const codeByTurn = new Map<number, string[]>()
  for (const m of await $.session.messages()) {
    if (m.role === 'user' && m.text.trim() !== '' && !(m.toolResults && m.toolResults.length > 0)) {
      turns.push({ index: turns.length + 1, prompt: m.text, codeBlocks: 0, tools: 0 })
      continue
    }
    const turn = turns[turns.length - 1]
    if (!turn || m.role !== 'assistant') continue
    turn.tools += m.toolUses.length
    const code = codeBlocksOf(parse(m.text))
    turn.codeBlocks += code.length
    codeByTurn.set(turn.index, [...(codeByTurn.get(turn.index) ?? []), ...code])
  }
  return { turns, codeByTurn }
}


export const register: Register = async (on, options) => {
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), lumenFramed: { markdown: async () => undefined } }))

  if (options.enabled === false) return
  isLinear = options.linear === true
  refLinksOn = options.refLinks !== false
  graphicsOn = options.graphics !== 'text'
  agentsOptionOff = options.agents === false
  themeOverrides = overridesFromOptions(options as Record<string, unknown>)
  toolStyle = oneOf(options.toolStyle, ['rail', 'chat', 'tree-dim', 'tree-bold', 'classic'] as const, 'rail')
  clockMode = oneOf(options.clock, ['off', '24h', '12h'] as const, '12h')
  renderStyle = {
    headingStyle: oneOf(options.headingStyle, ['label', 'banner', 'bold', 'underline', 'uppercase'] as const, 'label'),
    tableStyle: oneOf(options.tableStyle, ['fill', 'box', 'rules', 'grid', 'minimal'] as const, 'fill'),
    taskStyle: oneOf(options.taskStyle, ['checks', 'ticks', 'box', 'progress'] as const, 'ticks'),
    highlightNumbers: options.highlightNumbers !== false,
    highlightPaths: options.highlightPaths !== false,
    copyButtons: options.copyButtons !== false,
    mermaid: options.mermaid !== false,
    mermaidAscii: options.mermaidAscii === true,
    codeHighlight: oneOf(options.codeHighlight, ['lumen', 'engine'] as const, 'lumen'),
  }

  lastPercent = 0
  turnStart = 0

  on('session.start', async ($, e, next) => {
    const wanted = String(options.theme ?? 'auto')
    await loadTheme($, await warpOrNamed($, wanted))
    if (wanted === 'auto' || wanted === '') {
      $.clock.every(5000, () =>
        void warpOrNamed($, wanted).then(async picked => {
          if (picked !== theme.name) await loadTheme($, picked)
        }),
      )
    }
    await refreshPlaces($)
    sessionStartedAt = await $.clock.now()
    await $.command.register({ name: 'lumen', description: 'outline, agents, search, setup, export, band, theme, save, explain, handoff, demo', argumentHint: '[outline|agents|search|setup|export|band|theme|save|explain|handoff|demo]' })
    void refreshGit($)
    $.clock.every(15000, () => void refreshGit($))
    return next(e)
  })

  on('command.run', { command: 'lumen' }, async ($, e) => {
    const parts = e.args.trim().split(/\s+/).filter(Boolean)
    if (parts[0] && (PRESET_NAMES.includes(parts[0]) || parts[0] === 'random')) parts.unshift('theme')
    const [sub = '', ...rest] = parts
    if (sub === '' || sub === 'help') return { text: HELP }
    if (sub === 'demo') return { text: DEMO }
    if (sub === 'agents' && (rest[0] === 'off' || rest[0] === 'on')) {
      if (rest[0] === 'on') {
        if (agentsOptionOff) return { text: 'Agent cards are off in the plugin options (Agent cards in /config).' }
        await update($, agentsHidden, () => false)
        $.ui.invalidate('ui.render')
        return { text: 'Agent cards on.' }
      }
      await update($, agentsHidden, () => true)
      await $.ui.close({ id: AGENTS })
      $.ui.invalidate('ui.render')
      return { text: 'Agent cards off for this session. /lumen agents on brings them back.' }
    }
    if (['outline', 'search'].includes(sub) && ['off', 'close'].includes(rest[0] ?? '')) {
      await $.ui.close({ id: sub === 'outline' ? PANE : SEARCH })
      return { text: `${sub} pane closed.` }
    }
    if (sub === 'agents') {
      if (await agentsOff($)) return { text: 'Agent cards are off. Turn them on with /lumen agents on.' }
      await $.ui.open({ id: AGENTS, title: 'lumen · agents' })
      return { text: 'Agents pane opened.' }
    }
    if (sub === 'outline') {
      await $.ui.open({ id: PANE, title: 'lumen · outline' })
      return { text: 'outline pane opened.' }
    }
    if (sub === 'search') {
      const query = rest.join(' ')
      if (query) await update($, searchQuery, () => query)
      await $.ui.open({ id: SEARCH, title: 'lumen · search', focus: true })
      return { text: query ? `Searching for “${query}”.` : 'Search pane opened.' }
    }
    if (sub === 'setup') {
      const info = detectTerminal(await termEnv($))
      return { text: setupReport(info, { theme: theme.name, band: options.band !== false, diagramHints: options.diagramHints !== false, graphics: String(options.graphics ?? 'auto'), toolOutput: String(options.toolOutput ?? 'full'), linear: isLinear }) }
    }
    if (sub === 'export') {
      const now = new Date(await $.clock.now())
      const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, '-')
      const name = rest[0] ?? `lumen-session-${stamp}.html`
      const target = name.startsWith('/') ? name : `${await $.session.cwd()}/${name}`
      if (await $.fs.exists(target)) return { text: `${name} exists; refusing to overwrite.` }
      const t = theme.tokens
      const html = exportHtml(await $.session.messages(), {
        title: `Claude Code session · ${await $.session.cwd()}`,
        generatedAt: now.toISOString(),
        theme: { background: t.background, text: t.text, muted: t.muted, accent: t.accent, heading: t.heading, border: t.border, inlineCode: t.inlineCode, link: t.link, success: t.success, danger: t.danger, warning: t.warning, info: t.info },
      })
      await $.fs.write(target, html)
      return { text: `exported this session to ${name} (${Math.round(html.length / 1024)} KB).` }
    }
    if (sub === 'band') {
      const hidden = await update($, bandHidden, v => !v)
      return { text: `band ${hidden ? 'hidden' : 'shown'}.` }
    }
    if (sub === 'theme') {
      const name = rest[0] ?? ''
      if (name === '') {
        const opened = isLinear ? { isPlaced: false } : await $.ui.open({ id: THEMES, title: 'lumen · themes', focus: true, closeOnEscape: true, rows: PRESET_NAMES.length * 2 + 8 })
        if (opened.isPlaced) return { text: `Theme picker open (current: ${theme.name}). ↑↓ to move, Enter to apply, Esc to close.` }
        return { text: `Current theme: ${theme.name}. Themes: ${PRESET_NAMES.join(', ')}, random. Switch with /lumen <theme>.` }
      }
      if (!PRESET_NAMES.includes(name) && name !== 'random') return { text: `Unknown theme “${name}”. Themes: ${PRESET_NAMES.join(', ')}, random` }
      return { text: await switchTheme($, name) }
    }
    if (sub === 'save') {
      const n = Number(rest[0])
      const path = rest[1]
      if (!Number.isInteger(n) || n < 1 || !path) return { text: 'Usage: /lumen save <N> <path>' }
      const code = await nthLastCode($, n)
      if (code === null) return { text: `no code block #${n}.` }
      const target = path.startsWith('/') || path.startsWith('~') ? path : `${await $.session.cwd()}/${path}`
      if (await $.fs.exists(target)) return { text: `${path} exists; refusing to overwrite.` }
      await $.fs.write(target, code.endsWith('\n') ? code : `${code}\n`)
      return { text: `saved code block #${n} to ${path}.` }
    }
    if (sub === 'explain' || sub === 'handoff') {
      const prompt = sub === 'explain'
        ? 'Find the most recent error or failing command in this session. In under 150 words explain its likely root cause and the single next step to fix it. Use markdown.'
        : 'Write a handoff note for another engineer taking over this session: goal, what was done, files changed, open problems, next steps. Under 250 words, markdown, no preamble.'
      const answer = await $.model.fork({ prompt })
      if (!answer.isAnswered) return { text: `could not ${sub} (${answer.reason}).` }
      if (sub === 'handoff') await $.ui.copy({ text: answer.text })
      return { text: sub === 'handoff' ? `${answer.text}\n\n_(copied to clipboard)_` : answer.text }
    }
    return { text: HELP }
  })

  on('turn.start', async ($, e, next) => {
    turnChanges = []
    turnCount++
    turnStats = { startedAt: await $.clock.now(), steps: 0, tools: 0, costAtStart: (await $.session.usage()).cost?.usd ?? 0 }
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) turnStats.steps++
    return yield* next(e)
  })

  on('session.compact', async ($, e, next) => {
    const state = {
      files: sessionChanges.map(c => ({ file: c.file, added: c.added, removed: c.removed })),
      failingTests: acc.tests ? acc.tests.failures.map(f => f.name) : [],
      lastError,
      openSteps: [],
      background: (await readRuns($)).filter(r => r.status === 'running' || r.status === 'background').map(r => r.description),
    }
    const extra = compactInstructions(state)
    const text = compactNoticeText(e.trigger, compactKept(state))
    await showNotice($, text, 'warning')
    lastPercent = 0
    return next(extra ? { ...e, instructions: [e.instructions, extra].filter(Boolean).join('\n\n') } : e)
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' && turnCount > 0) {
      const tests = acc.tests ? { passed: acc.tests.passed, failed: acc.tests.failed } : null
      const report = sessionReport({ startedAt: sessionStartedAt, endedAt: await $.clock.now(), turns: turnCount, costUsd: (await $.session.usage()).cost?.usd ?? 0, files: sessionChanges.map(c => ({ file: c.file, added: c.added, removed: c.removed })), tests, agentsRun })
      $.ui.toast(report.split('\n').filter(Boolean).slice(0, 3).join(' · '), { timeoutMs: 8000 })
    }
    sessionChanges = []
    turnCount = 0
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    agentsRun++
    const now = await $.clock.now()
    await updateRuns($, runs => onSpawn(runs, { tool_use_id: e.tool_use_id, description: e.description, subagentType: e.subagentType, model: e.model, background: e.background, parentAgentId: e.parentAgentId }, now))
    const result = await next(e)
    if (result.agentId) {
      const agentId = result.agentId
      await updateRuns($, runs => onSpawned(runs, e.tool_use_id, agentId))
    }
    return result
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'composer' || e.origin.kind === 'bridge') {
      turnStart = await $.clock.now()
      if (clockMode !== 'off') {
        const at = turnStart
        await update($, promptLog, log => withRecord(log, { text: promptKey(e.text), at }))
      }
      acc = { edits: new Map(), commands: [], tests: null, costAtStart: (await $.session.usage()).cost?.usd ?? null }
    }
    if (!options.diagramHints || (e.origin.kind !== 'composer' && e.origin.kind !== 'bridge')) return next(e)
    return next({ ...e, context: [...(e.context ?? []), HINT] })
  })

  on('tool.call', async ($, e, next) => {
    const input = e as unknown as Record<string, unknown>
    const tool = String(e.tool)
    if (typeof input.tool_use_id === 'string') rememberInput(input.tool_use_id, input)
    if (typeof input.agentId === 'string') {
      const agentId = input.agentId
      void updateRuns($, runs => onToolCall(runs, agentId))
    }
    const ran = await next(e)
    if (input.agentId === undefined) turnStats.tools++
    if (ran.deny === undefined && ran.isError !== true && input.agentId === undefined) {
      turnChanges = accumulateChanges(turnChanges, tool, input)
      sessionChanges = accumulateChanges(sessionChanges, tool, input)
    }
    if (ran.isError === true) {
      const headline = errorHeadline(stripAnsi(outputText(ran.result ?? ran.text)))
      if (headline) lastError = headline
    }
    if (tool === 'Agent' && typeof input.tool_use_id === 'string') {
      const id = input.tool_use_id
      const now = await $.clock.now()
      await updateRuns($, runs => onAgentResult(runs, id, ran.result ?? ran.text, now, ran.isError === true))
    }
    if (ran.deny !== undefined) return ran
    const stats = editStats(tool, input)
    if (stats && typeof input.file_path === 'string' && !ran.isError) {
      const prev = acc.edits.get(input.file_path) ?? { added: 0, removed: 0 }
      acc.edits.set(input.file_path, { added: prev.added + stats.added, removed: prev.removed + stats.removed })
      const file = input.file_path
      await update($, files, list => {
        const old = list.find(f => f.file === file)
        const rest = list.filter(f => f.file !== file)
        return [...rest, { file, added: (old?.added ?? 0) + stats.added, removed: (old?.removed ?? 0) + stats.removed }].slice(-200)
      })
    }
    if (tool === 'Bash' && typeof input.command === 'string') {
      acc.commands.push({ command: input.command, isError: ran.isError === true })
      const tests = parseTestOutput(outputText(ran.result ?? ran.text))
      if (tests) acc.tests = tests
    }
    return ran
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    const cost = (await $.session.usage()).cost?.usd
    const summary = summarizeTurn({
      edits: [...acc.edits].map(([file, s]) => ({ file, ...s })),
      commands: acc.commands,
      tests: acc.tests,
      costUsd: cost !== undefined && acc.costAtStart !== null ? cost - acc.costAtStart : undefined,
      durationMs: 0,
    })
    const changes = turnChanges
    await update($, turnNotes, list => [...list, { durationMs: e.durationMs, summary, changes }].slice(-100))
    const failing = acc.tests ? acc.tests.failures.map(f => f.name) : []
    if (failing.length > 0 || (acc.commands.some(c => c.isError) && lastError)) {
      const [first] = nextSuggestions({ failingTests: failing, lastError, hasEdits: changes.length > 0 })
      if (first) void $.prompt.suggest({ text: first }).catch(() => undefined)
    }
    const surfaces = await $.session.surfaces().catch(() => [] as string[])
    if (!surfaces.includes('terminal') && !surfaces.includes('desktop')) {
      const u = await $.session.usage()
      $.ui.status(statusText({ contextPercent: u.context.percent ?? null, costUsd: u.cost?.usd ?? null, limits: u.rateLimits.map(l => ({ label: limitLabel(l.kind), percent: l.percentUsed })), git: await read($, git), edits: { files: sessionChanges.length, added: sessionChanges.reduce((a, c) => a + c.added, 0), removed: sessionChanges.reduce((a, c) => a + c.removed, 0) } }))
    }
    if (clockMode !== 'off') {
      const at = await $.clock.now()
      await update($, turnLog, log => withRecord(log, { durationMs: e.durationMs, at }))
    }
    if (e.durationMs >= 60000 && turnStart > 0) {
      const text = `✓ Turn done · ${formatDuration(e.durationMs)}`
      $.ui.toast(text, { timeoutMs: 6000 })
      await showNotice($, text, 'success')
    }
    if (acc.edits.size > 0 || acc.commands.length > 0) void refreshGit($)
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const at = await $.clock.now()
    for (const l of e.rateLimits) usageSamples = pushSample(usageSamples, { at, percent: l.percentUsed, kind: l.kind })
    if (e.cost) costSamples = pushSample(costSamples, { at, usd: e.cost.usd })
    const percent = e.context.percent
    if (percent !== undefined && e.changed.includes('context')) {
      for (const level of contextAlerts(lastPercent, percent)) {
        const text = level === '70' ? '▲ Context 70% full' : `▲ Context ${level}% full · try /compact`
        $.ui.toast(text, { timeoutMs: 8000 })
        await showNotice($, text, level === '70' ? 'warning' : 'danger')
      }
      lastPercent = percent
    }
    return next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    try {
      const ctx = await ctxFor($, e)
      return drawMarkdown(e.props.text, ctx, true, { isFirstOfReply: e.props.isFirstOfReply, isSummary: e.props.isSummary === true }) ?? next(e)
    } catch {
      return next(e)
    }
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    if (e.props.isErrored || isLinear && e.props.command !== 'lumen' || e.props.text.includes('\u001b')) return next(e)
    if (e.props.command === 'lumen' && e.props.args.trim() === 'theme' && e.props.text.includes('Current theme') && !isLinear) {
      const ctx = await ctxFor($, e)
      return asElement(themeGallery(PRESET_NAMES.map(name => ({ name, theme: resolveTheme({ name, env: themeEnv }) })), theme.name, ctx), ctx)
    }
    try {
      return drawMarkdown(e.props.text, await ctxFor($, e), false) ?? next(e)
    } catch {
      return next(e)
    }
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (e.props.isExpanded) for (const call of e.props.calls) if (call.tool_use_id) markExpanded(call.tool_use_id)
    if (options.toolRows === false || isLinear || e.props.isExpanded || e.props.calls.length === 0) return next(e)
    await refreshPlaces($)
    const ctx = await ctxFor($, e)
    const row = options.toolOutput === 'quiet' ? quietGroup(e.props.calls, e.props.isActive, ctx, places, toolStyle) : toolGroupRow(e.props.calls, e.props.isActive, ctx, places, toolStyle)
    return asElement(row, ctx)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const style = String(options.promptStyle ?? 'band') as PromptStyle
    const kind = e.props.origin.kind
    if (e.props.task && !isLinear && !e.props.isExpanded) {
      const task = e.props.task
      const text = e.props.text
      const runs = await readRuns($)
      const run = runs.find(r => (task.id !== undefined && r.agentId === task.id) || (task.toolUseId !== undefined && r.toolUseId === task.toolUseId) || r.id === task.toolUseId)
      if (run && (run.status === 'running' || run.status === 'background')) {
        $.clock.after(0, () => void $.clock.now().then(now => updateRuns($, list => onTaskNotification(list, task, text, now))))
      }
      if (!(await agentsOff($))) {
        const ctx = await ctxFor($, e)
        return asElement(taskNotificationRow(task, text, ctx, run), ctx)
      }
    }
    const own = (kind === 'composer' || kind === 'bridge') && !e.props.from && !e.props.task
    if (isLinear || e.props.isExpanded || !own || e.props.text.trim() === '') return next(e)
    let time: string | undefined
    if (clockMode !== 'off') {
      const at = sentAt(await read($, promptLog), e.props.text, await firstDrawnAt($, e.requestId))
      if (at !== undefined) time = clockText(at, await $.clock.now(), clockMode)
    }
    if (style === 'off') return time === undefined ? next(e) : next({ ...e, props: { ...e.props, text: `[${time}] ${e.props.text}` } })
    const ctx = await ctxFor($, e)
    const bubble = promptBubble(e.props.text, style, ctx, time)
    return style === 'band' && typeof bubble !== 'string' ? bubble : asElement(bubble, ctx)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const tool = e.props.tool
    const input = (e.props.input ?? {}) as Record<string, unknown>
    if (typeof e.props.tool_use_id === 'string' && e.props.input) rememberInput(e.props.tool_use_id, e.props.input)
    void input
    const command = tool === 'Bash' ? (e.props.input as { command?: unknown } | null)?.command : undefined
    const dangers = typeof command === 'string' ? dangerOf(command) : []
    const compact = options.toolRows !== false && !isLinear && !openCalls.has(e.props.tool_use_id)
    if (dangers.length === 0 && !compact) return next(e)
    if (compact) await refreshPlaces($)
    const ctx = await ctxFor($, e)
    const own = compact ? toolCallRow(e.props, ctx, places, toolStyle, options.toolOutput === 'quiet' ? 'quiet' : 'full') : await next(e)
    if (dangers.length === 0) return asElement(own, ctx)
    const { Box } = ctx.el
    return (
      <Box flexDirection="column" paddingLeft={LEFT_INSET}>
        {dangerRow(dangers, ctx)}
        {own}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const tool = e.props.tool
    const id = e.props.tool_use_id
    const input = (callInputs.get(id) ?? {}) as Record<string, unknown>
    const out = (e.props.output ?? {}) as Record<string, unknown>
    if (!isLinear && tool === 'ExitPlanMode') {
      const plan = typeof out.plan === 'string' ? out.plan : typeof input.plan === 'string' ? input.plan : ''
      if (plan) {
        const ctx = await ctxFor($, e)
        const state = e.props.isErrored ? 'rejected' : out.planWasEdited === true ? 'edited' : 'approved'
        return asElement(planCard(plan, ctx, { state, filePath: typeof out.filePath === 'string' ? out.filePath : undefined, render: md => drawMarkdown(md, ctx, false) ?? '' }), ctx)
      }
    }
    if (!isLinear && !e.props.isErrored) {
      if (tool === 'WebFetch' && typeof out.code === 'number') {
        const ctx = await ctxFor($, e)
        return asElement(webFetchCard(out as never, ctx, typeof input.url === 'string' ? input.url : undefined), ctx)
      }
      if (tool === 'NotebookEdit') {
        const ctx = await ctxFor($, e)
        return asElement(notebookCellCard({ ...input, ...out } as never, ctx, out as never), ctx)
      }
      if (tool === 'TodoWrite' && Array.isArray(out.newTodos)) {
        const ctx = await ctxFor($, e)
        return asElement(todoCard((out.oldTodos ?? []) as never, out.newTodos as never, ctx, renderStyle.taskStyle), ctx)
      }
      if (tool === 'TaskCreate' || tool === 'TaskUpdate') {
        const ctx = await ctxFor($, e)
        return asElement(taskRow(input as never, out as never, ctx), ctx)
      }
      if (tool === 'Monitor' && out.taskId !== undefined) {
        const ctx = await ctxFor($, e)
        const badge = monitorBadge(out as never, ctx, await $.clock.now())
        if (badge) return asElement(badge, ctx)
      }
    }
    if (tool === 'Agent' && !isLinear && !(await agentsOff($))) {
      const run = (await readRuns($)).find(r => r.id === id || r.toolUseId === id)
      if (run) {
        await refreshPlaces($)
        const ctx = await ctxFor($, e)
        return asElement(agentCard(run, ctx, places, await $.clock.now()), ctx)
      }
    }
    if (options.diffCards !== false && !isLinear && (tool === 'Edit' || tool === 'Write' || tool === 'MultiEdit') && !e.props.isErrored) {
      await refreshPlaces($)
      const ctx = await ctxFor($, e)
      const path = typeof input.file_path === 'string' ? input.file_path : ''
      const key = `${ctx.messageId}:diff`
      const card = resultDiffCard(path, e.props.output, ctx, places, ctx.folded.has(key), () => ctx.onToggleFold(key), input)
        ?? (tool === 'Edit' && path ? editDiffCard(path, String(input.old_string ?? ''), String(input.new_string ?? ''), ctx)
        : tool === 'Write' && path ? writeCard(path, String(input.content ?? ''), ctx)
        : quietRow(`${tool === 'Write' ? 'Wrote' : 'Edited'} ${path ? shortPath(path, places) : 'file'}`, ctx))
      return asElement(card, ctx)
    }
    if (e.props.isErrored && options.toolOutput === 'quiet' && !isLinear) {
      const f = failureLine(e.props.output)
      if (f) {
        const ctx = await ctxFor($, e)
        return asElement(failureRow(f, ctx, toolStyle), ctx)
      }
    }
    if (tool === 'Bash' && openCalls.has(id) && typeof input.command === 'string' && !isLinear) {
      const ctx = await ctxFor($, e)
      return asElement(expandedShell(input.command, e.props.output, ctx), ctx)
    }
    if (options.toolOutput === 'quiet' && READ_TOOLS.has(tool) && !e.props.isErrored) {
      const lines = stripAnsi(outputText(e.props.output) || (Array.isArray(e.props.output) ? e.props.output.join('\n') : '')).split('\n').filter(l => l.trim() !== '').length
      const summary = quietSummary(tool, callInputs.get(e.props.tool_use_id), e.props.output, false) ?? (tool !== 'Bash' && lines > 0 ? `${tool} — ${lines} line${lines === 1 ? '' : 's'} of output` : null)
      if (summary) {
        const ctx = await ctxFor($, e)
        return asElement(quietRow(summary, ctx), ctx)
      }
      if (tool === 'Bash') {
        const ctx = await ctxFor($, e)
        const preview = quietShellResult(e.props.output, ctx)
        if (preview) return asElement(preview, ctx)
      }
    }
    if (tool !== 'Bash') return next(e)
    const text = stripAnsi(outputText(e.props.output))
    if (text === '') return next(e)
    const command = typeof input.command === 'string' ? input.command : ''
    const glab = command && isGlabCommand(command) ? parseGlab(text, command) : null
    const typecheck = glab ? null : parseTypecheck(text, command)
    const tests = glab || typecheck ? null : parseTestOutput(text)
    const frames = glab || typecheck || tests ? null : parseStackTrace(text)
    const http = glab || typecheck || tests || frames ? null : parseHttpResponse(text)
    const bgCtx = await ctxFor($, e)
    const bg = bgTaskBadge(out as never, bgCtx)
    const json = !glab && !typecheck && !tests && !frames && !http && /^\s*[[{]/.test(text) && text.split('\n').length > 12 ? jsonOutputCard(text, bgCtx, id) : null
    if (json) {
      const { Box } = bgCtx.el
      return (
        <Box flexDirection="column">
          {bg ?? ''}
          {json}
        </Box>
      )
    }
    if (!glab && !typecheck && !tests && !frames && !http && !bg) return next(e)
    const own = await next(e)
    const ctx = bgCtx
    const { Box } = ctx.el
    let delta: RenderNode | null = null
    if (tests && command) {
      const key = command.replace(/\s+/g, ' ').trim()
      const prev = lastTestsByCommand.get(key)
      if (prev) delta = deltaChip(testDelta(prev, tests), ctx)
      lastTestsByCommand.set(key, tests)
      if (lastTestsByCommand.size > 50) lastTestsByCommand.delete(lastTestsByCommand.keys().next().value!)
    }
    const card = glab ? glabCard(glab, ctx) : typecheck ? typecheckCard(typecheck, ctx) : tests ? testCard(tests, ctx) : frames ? stackCard(errorHeadline(text), frames, ctx) : http ? httpCard(http, ctx) : null
    return (
      <Box flexDirection="column">
        {bg ?? ''}
        {card ?? ''}
        {delta ?? ''}
        {own}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const notes = await read($, turnNotes)
    const summary = matchNote(notes.map(n => ({ durationMs: n.durationMs, text: n.summary })), e.props.durationMs) ?? ''
    let time: string | undefined
    if (clockMode !== 'off') {
      const at = endedAt(await read($, turnLog), e.props.durationMs, await firstDrawnAt($, e.requestId))
      if (at !== undefined) time = clockText(at, await $.clock.now(), clockMode)
    }
    const ctx = await ctxFor($, e)
    void summary
    const { Box: FBox, Text: FText } = ctx.el
    const clockNode = time ? <FText {...(ctx.theme.isMono ? { dimColor: true } : { color: ctx.theme.tokens.muted })}>{` · ${time}`}</FText> : undefined
    return <FBox key={`footer:${e.requestId}`} marginTop={1} paddingLeft={LEFT_INSET}>{turnFooter(e.props.word, formatDuration(e.props.durationMs), '', ctx, clockNode)}</FBox>
    const footer = turnFooter(e.props.word, formatDuration(e.props.durationMs), summary, ctx, time ? clockSuffix(time, ctx) : undefined)
    const note = [...notes].reverse().find(n => Math.abs(n.durationMs - e.props.durationMs) <= 2000)
    const changes = note?.changes ?? []
    if (changes.length === 0 || isLinear) return asElement(footer, ctx)
    const key = `changes:${e.requestId}`
    const { Box } = ctx.el
    return (
      <Box key={key} flexDirection="column">
        {footer}
        {changesCard(changes, ctx, { expanded: ctx.folded.has(key), onToggle: () => ctx.onToggleFold(key), onCopyPaths: () => ctx.onCopy(changes.map(c => c.file).join('\n')) })}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    if (!options.band || (await read($, bandHidden))) return next(e)
    const usage = await $.session.usage()
    const now = await $.clock.now()
    const status = await read($, git)
    const touched = await read($, files)
    const ctx = await ctxFor($, e, e.props.bodyColumns)
    const hideAgents = await agentsOff($)
    return asElement(band(
      {
        contextPercent: usage.context.percent ?? null,
        contextTokens: usage.context.tokens ? `${compactTokens(usage.context.tokens)}/${compactTokens(usage.context.window)}` : null,
        costUsd: usage.cost?.usd ?? null,
        limits: usage.rateLimits.map(l => {
          const burn = burnChipData({ label: limitLabel(l.kind), percent: l.percentUsed, rate: burnRate(usageSamples, l.kind, now), resetsAt: l.resetsAt ? Date.parse(l.resetsAt) : undefined, now })
          return { label: limitLabel(l.kind), percent: l.percentUsed, resetsIn: l.resetsAt ? resetCountdown(l.resetsAt, now) : null, burn: burn.warning ? burn.text.replace(/^\S+ \d+% /, '') : null }
        }),
        costRate: costRateText(costBurn(costSamples, now)) || null,
        git: status,
        agents: hideAgents ? undefined : summarizeAgents(await readRuns($), now),
        notice: await read($, notice).then(n => (n && n.until > now ? { text: n.text, level: n.level } : null)),
        edits: touched.reduce((a, f) => ({ files: a.files + 1, added: a.added + f.added, removed: a.removed + f.removed }), { files: 0, added: 0, removed: 0 }),
      },
      ctx,
      meter,
    ), ctx)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { turns, codeByTurn } = await turnsOf($)
    const touched = await read($, files)
    const ctx = await ctxFor($, e, e.props.bodyColumns)
    const room = Math.max(8, (e.viewport?.rows ?? 30) - 4)
    return asElement(outline(turns, touched, ctx, {
      copyTurn: index => void copy($, (codeByTurn.get(index) ?? []).join('\n\n'), e.surface),
      copyFile: file => void copy($, file, e.surface),
    }, room), ctx)
  }).catch(($, e, next) => {
    const { Text } = $.ui.resolve(e)
    return <Text color="red">lumen pane error ({next.error.kind}): {(next.error.message ?? 'no message').slice(0, 300)}</Text>
  })

  on('ui.render', { component: 'Pane', requestId: SEARCH }, async ($, e) => {
    const query = await read($, searchQuery)
    const marks = await read($, bookmarks)
    const messages = await $.session.messages()
    const hits = query.trim() ? searchTranscript(messages, query, { limit: 40 }) : []
    const ctx = await ctxFor($, e, e.props.bodyColumns)
    const room = Math.max(8, (e.viewport?.rows ?? 30) - 4)
    return asElement(paneFrame(ctx, [sectionHeader('Search', query.trim() ? hits.length : null, ctx), searchPane({ query, hits, bookmarks: marks }, ctx, {
      onQuery: q => void update($, searchQuery, () => q),
      onCopy: hit => void copy($, messages[hit.messageIndex]?.text ?? hit.snippet, e.surface),
      onBookmark: hit => void $.clock.now().then(now => update($, bookmarks, list => toggleBookmark(list, hit, now))),
      onRemoveBookmark: id => void update($, bookmarks, list => removeBookmark(list, id)),
    }, room)]), ctx)
  }).catch(($, e, next) => {
    const { Text } = $.ui.resolve(e)
    return <Text color="red">lumen pane error ({next.error.kind}): {(next.error.message ?? 'no message').slice(0, 300)}</Text>
  })

  on('ui.render', { component: 'Pane', requestId: THEMES }, async ($, e) => {
    const ctx = await ctxFor($, e, e.props.bodyColumns)
    return asElement(paneFrame(ctx, [themePicker(PRESET_NAMES.map(name => ({ name, theme: resolveTheme({ name, env: themeEnv }) })), theme.name, ctx, name => void pickTheme($, name))]), ctx)
  }).catch(($, e, next) => {
    const { Text } = $.ui.resolve(e)
    return <Text color="red">lumen pane error ({next.error.kind}): {(next.error.message ?? 'no message').slice(0, 300)}</Text>
  })

  on('ui.render', { component: 'Pane', requestId: AGENTS }, async ($, e) => {
    if (await agentsOff($)) {
      const { Text } = $.ui.resolve(e)
      return <Text>Agent cards are off. /lumen agents on turns them back on.</Text>
    }
    const runs = await readRuns($)
    const ctx = await ctxFor($, e, e.props.bodyColumns)
    const room = Math.max(8, (e.viewport?.rows ?? 30) - 4)
    return asElement(agentsPane(runs, ctx, {
      copySummary: runId => {
        const run = runs.find(r => r.id === runId)
        void copy($, run?.report ?? run?.summary ?? run?.description ?? '', e.surface)
      },
    }, room, await $.clock.now()), ctx)
  }).catch(($, e, next) => {
    const { Text } = $.ui.resolve(e)
    return <Text color="red">lumen pane error ({next.error.kind}): {(next.error.message ?? 'no message').slice(0, 300)}</Text>
  })

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    if (isLinear || turnStats.startedAt === 0) return next(e)
    const now = await $.clock.now()
    const cost = (await $.session.usage()).cost?.usd ?? turnStats.costAtStart
    const running = (await agentsOff($)) ? 0 : (await readRuns($)).filter(r => r.status === 'running' || r.status === 'background').length
    const extra = spinnerSuffix({ elapsedMs: now - turnStats.startedAt, costDeltaUsd: cost - turnStats.costAtStart, steps: turnStats.steps, tools: turnStats.tools, mode: e.props.mode, agentsRunning: running })
    return next(extra ? { ...e, props: { ...e.props, suffix: `${e.props.suffix}${extra}` } } : e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    if (e.props.isDraft || isLinear || e.props.tail) return next(e)
    const usage = await $.session.usage()
    const g = await read($, git)
    const cost = usage.cost?.usd !== undefined ? `$${usage.cost.usd.toFixed(2)}` : undefined
    const limits = usage.rateLimits.map(l => `${limitLabel(l.kind)} ${Math.round(l.percentUsed)}%`)
    const tail = promptTail({ contextPercent: usage.context.percent ?? null, branch: g?.branch ?? null, dirty: g ? g.staged + g.unstaged + g.untracked : 0, files: sessionChanges.length, cost, limits })
    return next(tail ? { ...e, props: { ...e.props, tail } } : e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const quiet = options.toolOutput === 'quiet'
    if (!quiet && !isLinear) return next(e)
    return next({ ...e, props: { ...e.props, modes: [...e.props.modes, ...lumenModeBadge({ quiet, linear: isLinear })] } })
  }).catch(($, e, next) => next(e))

  on('lumenFramed.markdown', async ($, e, next) => {
    const ctx = await ctxFor($, { surface: e.surface as RenderSurface, component: 'AssistantMessage', requestId: 'lumen-markdown', viewport: { columns: e.columns + 4 } })
    const tree = drawMarkdown(e.text, { ...ctx, style: { ...renderStyle, copyButtons: false } }, false)
    return tree ? { value: tree } : next(e)
  })
}
