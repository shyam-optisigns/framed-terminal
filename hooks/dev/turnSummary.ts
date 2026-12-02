import type { TestSummary } from './testResults'

export type TurnSummaryInput = {
  edits: { file: string; added: number; removed: number }[]
  commands: { command: string; isError: boolean }[]
  tests: TestSummary | null
  costUsd?: number
  durationMs: number
}

export const formatDuration = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number): string => String(n).padStart(2, '0')
  if (h > 0) return `${h}h ${pad(m)}m`
  if (m > 0) return `${m}m ${pad(s)}s`
  return `${s}s`
}

export const summarizeTurn = (input: TurnSummaryInput): string => {
  const parts: string[] = []
  const files = new Set(input.edits.map(e => e.file))
  if (files.size > 0) {
    const added = input.edits.reduce((s, e) => s + e.added, 0)
    const removed = input.edits.reduce((s, e) => s + e.removed, 0)
    parts.push(`edited ${files.size} file${files.size === 1 ? '' : 's'} (+${added} −${removed})`)
  }
  if (input.commands.length > 0) {
    const failed = input.commands.filter(c => c.isError).length
    parts.push(`ran ${input.commands.length} command${input.commands.length === 1 ? '' : 's'}${failed > 0 ? ` (${failed} failed)` : ''}`)
  }
  const t = input.tests
  if (t) {
    const total = t.passed + t.failed
    if (t.failed > 0) parts.push(`tests ✗ ${t.passed}/${total} (${t.failed} failed)`)
    else parts.push(`tests ✓ ${t.passed}/${total}${t.skipped > 0 ? ` (${t.skipped} skipped)` : ''}`)
  }
  if (input.durationMs >= 500) parts.push(formatDuration(input.durationMs))
  if (input.costUsd !== undefined) parts.push(`$${input.costUsd.toFixed(2)}`)
  if (parts.length === 0) return ''
  parts[0] = parts[0]!.charAt(0).toUpperCase() + parts[0]!.slice(1)
  return parts.join(' · ')
}
