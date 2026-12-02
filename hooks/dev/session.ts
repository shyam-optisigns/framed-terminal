import { formatDuration } from './turnSummary'

export type SpinnerMode = 'requesting' | 'responding' | 'thinking' | 'tool-input' | 'tool-use'

export const modeGlyph = (mode: string): string => {
  switch (mode) {
    case 'requesting': return '↑'
    case 'responding': return '↓'
    case 'thinking': return '∴'
    case 'tool-input': return '≫'
    case 'tool-use': return '▸'
    default: return '·'
  }
}

export type SpinnerSuffixInput = {
  elapsedMs: number
  costDeltaUsd: number | null
  steps: number
  tools: number
  mode: string
  agentsRunning: number
}

export const spinnerSuffix = (i: SpinnerSuffixInput): string => {
  const parts: string[] = []
  if (i.elapsedMs >= 1000) parts.push(formatDuration(i.elapsedMs))
  if (i.costDeltaUsd !== null && i.costDeltaUsd >= 0.005) parts.push(`$${i.costDeltaUsd.toFixed(2)}`)
  if (i.steps > 0) parts.push(`step ${i.steps}`)
  if (i.tools > 0) parts.push(`${i.tools} tool${i.tools === 1 ? '' : 's'}`)
  if (i.agentsRunning > 0) parts.push(`${i.agentsRunning} agent${i.agentsRunning === 1 ? '' : 's'}`)
  if (i.mode === 'thinking') parts.push('thinking')
  return parts.length === 0 ? '' : ` · ${parts.join(' · ')}`
}

export type SessionState = {
  startedAt: number
  endedAt: number
  turns: number
  costUsd: number | null
  files: { file: string; added: number; removed: number }[]
  tests: { passed: number; failed: number } | null
  agentsRun: number
}

export const sessionReport = (s: SessionState): string => {
  const added = s.files.reduce((n, f) => n + f.added, 0)
  const removed = s.files.reduce((n, f) => n + f.removed, 0)
  const lines = ['**Session summary**', '']
  lines.push(`- Duration: ${formatDuration(s.endedAt - s.startedAt)}`)
  lines.push(`- Turns: ${s.turns}`)
  if (s.costUsd !== null) lines.push(`- Cost: $${s.costUsd.toFixed(2)}`)
  lines.push(`- Files changed: ${s.files.length}${s.files.length > 0 ? ` (+${added} −${removed})` : ''}`)
  if (s.tests) lines.push(`- Tests: ${s.tests.failed > 0 ? `${s.tests.failed} failing, ${s.tests.passed} passing` : `${s.tests.passed} passing`}`)
  else lines.push('- Tests: not run')
  lines.push(`- Agents run: ${s.agentsRun}`)
  return lines.join('\n')
}

export type SuggestState = { failingTests: string[]; lastError?: string; typecheckFailed?: boolean; hasEdits?: boolean }

export const nextSuggestions = (s: SuggestState): string[] => {
  const out: string[] = []
  if (s.failingTests.length > 0) out.push(`fix the failing test "${s.failingTests[0]!.replace(/[^\w .\/:>()\[\]#,+@=-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)}"`)
  if (s.lastError || s.failingTests.length > 0) out.push('/lumen explain')
  if (s.typecheckFailed) out.push('run the type check again')
  else if (s.failingTests.length > 0) out.push('run the tests again')
  else if (s.hasEdits && !s.lastError) out.push('run the tests')
  return out.slice(0, 3)
}

export const PROMPT_TAIL_MAX = 72

export type PromptTailInput = { contextPercent: number | null; branch: string | null; dirty: number; files: number; cost?: string; limits?: string[] }

export const promptTail = (i: PromptTailInput): string => {
  const ctx = i.contextPercent === null ? '' : `ctx ${Math.round(i.contextPercent)}%`
  const files = i.files > 0 ? `${i.files} file${i.files === 1 ? '' : 's'}` : ''
  const build = (branchMax: number): string => {
    let branch = ''
    if (i.branch) {
      const b = i.branch.length > branchMax ? `${i.branch.slice(0, Math.max(1, branchMax - 1))}…` : i.branch
      branch = `⎇ ${b}${i.dirty > 0 ? ` ●${i.dirty}` : ''}`
    }
    return [ctx, i.cost ?? '', ...(i.limits ?? []), branch, files].filter(Boolean).join(' · ')
  }
  let max = 20
  let out = build(max)
  while (Array.from(out).length > PROMPT_TAIL_MAX && max > 3) out = build(--max)
  if (Array.from(out).length > PROMPT_TAIL_MAX) out = [ctx, i.cost ?? '', ...(i.limits ?? [])].filter(Boolean).join(' · ')
  return Array.from(out).slice(0, PROMPT_TAIL_MAX).join('')
}

export const lumenModeBadge = (i: { quiet: boolean; linear: boolean; theme?: string }): string[] => {
  const out: string[] = []
  if (i.quiet) out.push('lumen quiet')
  if (i.linear) out.push('lumen linear')
  if (i.theme && out.length === 0) out.push(`lumen ${i.theme}`)
  return out
}

export type StatusData = {
  contextPercent: number | null
  costUsd: number | null
  limits: { label: string; percent: number }[]
  git: { branch: string; staged: number; unstaged: number; untracked: number } | null
  edits: { files: number; added: number; removed: number }
}

export const STATUS_MAX = 120

export const statusText = (d: StatusData): string => {
  const parts: string[] = []
  if (d.contextPercent !== null) parts.push(`ctx ${Math.round(d.contextPercent)}%`)
  if (d.costUsd !== null) parts.push(`$${d.costUsd.toFixed(2)}`)
  for (const l of d.limits) parts.push(`${l.label} ${Math.round(l.percent)}%`)
  if (d.git) {
    const dirty = d.git.staged + d.git.unstaged + d.git.untracked
    parts.push(`⎇ ${d.git.branch}${dirty > 0 ? ` ●${dirty}` : ''}`)
  }
  if (d.edits.files > 0) parts.push(`${d.edits.files} file${d.edits.files === 1 ? '' : 's'} +${d.edits.added} −${d.edits.removed}`)
  const out = parts.join(' · ')
  const chars = Array.from(out)
  return chars.length <= STATUS_MAX ? out : `${chars.slice(0, STATUS_MAX - 1).join('')}…`
}
