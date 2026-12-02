import { stripAnsi } from './ansi'

export type Failure = { text: string; isRefusal: boolean }

const NOISE = /^(?:(?:Error:\s*)?Exit code \d+|at\s+(?:\S+\s+\()?\S+:\d+(?::\d+)?\)?|Node\.js v\d.*|exit status \d+|\.\.\. \d+ more)$/i

const REFUSAL =
  /^(?:Error:\s*)?(?:The user doesn't want to proceed|Permission (?:for|to) .*\bdenied|.*\bdenied by (?:the )?user\b|The server-side auto mode classifier|.*\bblocked by (?:a |the )?(?:\S+ )?(?:hook|classifier)|\S+ hook error:|(?:PreToolUse|PostToolUse|UserPromptSubmit)\S* (?:hook )?(?:error|blocked))/i

const EXIT_CODE = /^(?:Error:\s*)?Exit code \d+/m

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

const textOf = (output: unknown): string | null => {
  if (typeof output === 'string') return output
  if (Array.isArray(output)) {
    const parts = output.map(textOf).filter((x): x is string => x !== null)
    return parts.length > 0 ? parts.join('\n') : null
  }
  const r = rec(output)
  if (!r) return null
  const err = typeof r.stderr === 'string' && r.stderr.trim() !== '' ? r.stderr : null
  if (err !== null) return err
  for (const key of ['stdout', 'error', 'text', 'content', 'output', 'result', 'message']) {
    const t = textOf(r[key])
    if (t !== null && t.trim() !== '') return t
  }
  return null
}

export const refusalReason = (output: unknown): string | null => {
  const raw = textOf(output)
  if (raw === null) return null
  const text = stripAnsi(raw).trim()
  if (EXIT_CODE.test(text) || !REFUSAL.test(text)) return null
  return text.replace(/\s+/g, ' ')
}

export const failureLine = (output: unknown): Failure | null => {
  const refusal = refusalReason(output)
  if (refusal !== null) return { text: refusal, isRefusal: true }
  const raw = textOf(output)
  if (raw === null) return null
  const lines = stripAnsi(raw)
    .split('\n')
    .map(l => l.trim())
    .filter(l => l !== '' && !NOISE.test(l))
  const last = lines[lines.length - 1]
  return last === undefined ? null : { text: last, isRefusal: false }
}
