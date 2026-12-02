import { stripAnsi } from './ansi'

export type ErrorKind = 'rejected' | 'hook' | 'permission' | 'not-found' | 'timeout' | 'exit' | 'network' | 'test' | 'edit-mismatch' | 'other'

export type ErrorClass = { kind: ErrorKind; short: string }

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

const textOf = (output: unknown): string => {
  if (typeof output === 'string') return output
  if (Array.isArray(output)) return output.map(textOf).filter(t => t !== '').join('\n')
  const r = rec(output)
  if (!r) return ''
  const parts: string[] = []
  for (const key of ['stderr', 'error', 'message', 'stdout', 'text', 'content', 'output', 'result']) {
    const t = textOf(r[key])
    if (t.trim() !== '') parts.push(t)
  }
  return parts.join('\n')
}

const EXIT_CODE = /^(?:Error:\s*)?Exit code (\d+)/im

const REJECTED = /the user doesn't want to proceed|tool use was rejected|user rejected|rejected by (?:the )?user|denied by (?:the )?user|request interrupted by user|user declined|user denied/i

const HOOK = /\bhook (?:error|blocked|denied)|blocked by (?:a |the )?(?:\S+ )?hook|(?:pretooluse|posttooluse|userpromptsubmit)\S* (?:hook )?(?:error|blocked|denied)|\S+ hook error:/i

const EDIT_MISMATCH =
  /string to replace not found|old_string.{0,40}(?:not found|not unique|multiple)|found \d+ matches? of the string|file has been modified since|has not been read yet|must read the file|read it first|no changes to make|old_string and new_string are exactly the same|replace_all/i

const PERMISSION = /permission (?:for|to) .{0,80}denied|permission denied|\bEACCES\b|\bEPERM\b|operation not permitted|requires permission|don't have permission|auto mode classifier|not allowed to use|access denied/i

const TIMEOUT = /timed out|\bETIMEDOUT\b|deadline exceeded|timeout (?:exceeded|of \d)|exceeded (?:the )?(?:\d+\s*(?:ms|s|sec|seconds|m|min)\b|time ?limit|timeout)/i

const NOT_FOUND = /\bENOENT\b|no such file or directory|file does not exist|file not found|command not found|cannot find (?:the )?(?:file|path|module)|path does not exist|does not exist|no files? found|not found: |no matches found|is not a directory/i

const NETWORK = /\bECONNREFUSED\b|\bECONNRESET\b|\bENOTFOUND\b|\bEAI_AGAIN\b|getaddrinfo|socket hang up|connection (?:refused|reset|closed)|fetch failed|network (?:error|is unreachable)|could not resolve host|status code (?:4|5)\d\d|http (?:4|5)\d\d|request failed with status/i

const TEST =
  /\b\d+ (?:tests? )?(?:failed|failing)\b|\bTests?:\s+\d+ failed|\b\d+ fail\b|\btests? failed\b|\bAssertionError\b|\bFAIL\b\s+\S|expected .{1,80}(?:received|to (?:be|equal|match))|✗|✕/i

const EXIT = /exit code \d+|exited with|non-zero|exit status \d+|command failed|returned (?:a )?non-zero/i

const SHORT: Record<ErrorKind, string> = {
  rejected: 'declined',
  hook: 'blocked by hook',
  permission: 'no permission',
  'not-found': 'not found',
  timeout: 'timed out',
  exit: 'failed',
  network: 'network error',
  test: 'tests failed',
  'edit-mismatch': 'edit mismatch',
  other: 'failed',
}

export const errorShort = (kind: ErrorKind): string => SHORT[kind]

export const classifyError = (_tool: string, output: unknown): ErrorClass => {
  const text = stripAnsi(textOf(output)).trim()
  const done = (kind: ErrorKind, short: string = SHORT[kind]): ErrorClass => ({ kind, short })
  if (text === '') return done('other')
  const exit = EXIT_CODE.exec(text)
  if (!exit) {
    if (REJECTED.test(text)) return done('rejected')
    if (HOOK.test(text)) return done('hook')
  }
  if (EDIT_MISMATCH.test(text) && !exit) return done('edit-mismatch')
  if (PERMISSION.test(text)) return done('permission')
  if (TIMEOUT.test(text)) return done('timeout')
  if (NOT_FOUND.test(text)) return done('not-found')
  if (NETWORK.test(text)) return done('network')
  if (TEST.test(text)) return done('test')
  if (exit) return done('exit', `exit ${exit[1]}`)
  if (EXIT.test(text)) return done('exit')
  return done('other')
}
