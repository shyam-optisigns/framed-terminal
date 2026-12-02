import { stripAnsi } from './ansi'
import { isReadOnlyCommand } from './shell'

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

const outText = (output: unknown): string | null => {
  if (typeof output === 'string') return output
  if (Array.isArray(output)) {
    const parts = output.map(outText).filter((x): x is string => x !== null)
    return parts.length > 0 ? parts.join('\n') : null
  }
  const r = rec(output)
  if (!r) return null
  for (const key of ['stdout', 'content', 'text', 'output', 'result']) {
    const t = outText(r[key])
    if (t !== null) return t
  }
  const file = rec(r.file)
  if (file) return outText(file.content)
  return null
}

const countLines = (text: string): number => {
  if (text === '') return 0
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines.length
}

const plural = (n: number, word: string): string => `${n} ${n === 1 ? word : word.endsWith('ch') ? `${word}es` : `${word}s`}`

const shortText = (s: string, max: number): string => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length <= max ? one : `${one.slice(0, max - 1)}…`
}

const formatBytes = (n: number): string => {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

const hostOf = (url: string): string => {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url)
  return m ? m[1]!.replace(/^www\./, '') : url
}

const readSummary = (input: Record<string, unknown>, output: unknown): string | null => {
  const path = str(input.file_path) ?? str(input.path)
  if (!path) return null
  const offset = num(input.offset)
  const limit = num(input.limit)
  if (offset !== null && limit !== null) return `Read ${path} (lines ${offset}–${offset + limit - 1})`
  const r = rec(output)
  const file = r ? rec(r.file) : null
  const total = (file ? num(file.totalLines) ?? num(file.numLines) : null) ?? (r ? num(r.numLines) : null)
  if (total !== null) return `Read ${path} (${plural(total, 'line')})`
  const text = outText(output)
  if (text !== null && text !== '') {
    const n = countLines(text)
    return offset !== null ? `Read ${path} (lines ${offset}–${offset + n - 1})` : `Read ${path} (${plural(n, 'line')})`
  }
  return `Read ${path}`
}

const grepSummary = (input: Record<string, unknown>, output: unknown): string | null => {
  const pattern = str(input.pattern)
  if (!pattern) return null
  const where = str(input.path)
  const head = `Searched “${shortText(pattern, 60)}”${where ? ` in ${where}` : ''}`
  const r = rec(output)
  const text = outText(output)
  const files = r ? num(r.numFiles) : null
  if (r && files !== null && text === null) return `${head} — ${plural(files, 'file')}`
  if (text === null) return head
  if (/^no (files|matches)/i.test(text.trim()) || text.trim() === '') return `${head} — no matches`
  const lines = text.split('\n').filter(l => l.trim() !== '' && !/^(found \d+|\(.*\))/i.test(l.trim()))
  const mode = str(input.output_mode)
  if (mode === 'files_with_matches' || mode === null) {
    const looksLikeMatches = lines.some(l => /^[^\s:]+:\d+[:-]/.test(l))
    if (!looksLikeMatches) return `${head} — ${plural(lines.length, 'file')}`
  }
  if (mode === 'count') {
    let total = 0
    for (const l of lines) {
      const m = /:(\d+)$/.exec(l)
      if (m) total += Number(m[1])
    }
    return `${head} — ${plural(total, 'match')} in ${plural(lines.length, 'file')}`
  }
  const fileSet = new Set<string>()
  let matches = 0
  for (const l of lines) {
    const m = /^([^\s:][^:]*):\d+[:-]/.exec(l)
    if (m) {
      fileSet.add(m[1]!)
      matches++
    } else if (/^--$/.test(l)) continue
    else matches++
  }
  if (fileSet.size > 0) return `${head} — ${plural(matches, 'match')} in ${plural(fileSet.size, 'file')}`
  return `${head} — ${plural(matches, 'match')}`
}

const globSummary = (input: Record<string, unknown>, output: unknown): string | null => {
  const pattern = str(input.pattern)
  if (!pattern) return null
  const r = rec(output)
  let n: number | null = r ? num(r.numFiles) : null
  if (n === null && r && Array.isArray(r.filenames)) n = r.filenames.length
  if (n === null && Array.isArray(output)) n = output.length
  if (n === null) {
    const text = outText(output)
    if (text !== null) n = /^no files/i.test(text.trim()) ? 0 : countLines(text)
  }
  return n === null ? `Listed files matching ${pattern}` : `Listed ${plural(n, 'file')} matching ${pattern}`
}

const bashSummary = (input: Record<string, unknown>, output: unknown): string | null => {
  const command = str(input.command)
  if (!command || !isReadOnlyCommand(command)) return null
  const shown = shortText(command, 60)
  const text = outText(output)
  if (text === null) return `Ran \`${shown}\``
  return `Ran \`${shown}\` — ${plural(countLines(text), 'line')} of output`
}

const fetchSummary = (input: Record<string, unknown>, output: unknown): string | null => {
  const url = str(input.url)
  if (!url) return null
  const r = rec(output)
  const bytes = r ? num(r.bytes) : null
  const text = outText(output)
  const size = bytes ?? (text !== null ? text.length : null)
  return size !== null ? `Fetched ${hostOf(url)} (${formatBytes(size)})` : `Fetched ${hostOf(url)}`
}

const searchSummary = (input: Record<string, unknown>, output: unknown): string | null => {
  const query = str(input.query)
  if (!query) return null
  const head = `Searched the web for “${shortText(query, 60)}”`
  const r = rec(output)
  let n: number | null = null
  if (r && Array.isArray(r.results)) n = r.results.length
  else if (Array.isArray(output)) n = output.length
  else {
    const text = outText(output)
    if (text !== null) {
      const links = text.match(/https?:\/\//g)
      const numbered = text.match(/^\s*\d+\.\s/gm)
      n = numbered ? numbered.length : links ? links.length : null
    }
  }
  return n === null ? head : `${head} — ${plural(n, 'result')}`
}

export const quietSummary = (tool: string, input: unknown, output: unknown, isError: boolean): string | null => {
  if (isError) return null
  const i = rec(input)
  if (!i) return null
  switch (tool) {
    case 'Read':
      return readSummary(i, output)
    case 'Grep':
      return grepSummary(i, output)
    case 'Glob':
      return globSummary(i, output)
    case 'Bash':
      return bashSummary(i, output)
    case 'WebFetch':
      return fetchSummary(i, output)
    case 'WebSearch':
      return searchSummary(i, output)
    default:
      return null
  }
}

const streamLines = (value: unknown): string[] => {
  if (typeof value !== 'string' || value === '') return []
  const lines = stripAnsi(value).replace(/\r\n?/g, '\n').split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

export const shellStreams = (output: unknown): { stdout: string[]; stderr: string[] } => {
  if (typeof output === 'string') return { stdout: streamLines(output), stderr: [] }
  const r = rec(output)
  return r ? { stdout: streamLines(r.stdout), stderr: streamLines(r.stderr) } : { stdout: [], stderr: [] }
}

export type ShellPreview = { lines: string[]; more: number }

export const QUIET_PREVIEW_LINES = 3

export const quietPreview = (output: unknown, limit: number = QUIET_PREVIEW_LINES): ShellPreview | null => {
  const r = rec(output)
  if (r && (r.backgroundTaskId !== undefined && r.backgroundTaskId !== null && r.backgroundTaskId !== '')) return null
  if (r && (r.isImage === true || r.interrupted === true)) return null
  const { stdout, stderr } = shellStreams(output)
  const real = [...stdout, ...stderr].filter(l => l.trim() !== '')
  return { lines: real.slice(0, limit), more: Math.max(0, real.length - limit) }
}
