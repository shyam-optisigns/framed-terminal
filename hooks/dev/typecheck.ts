import { stripAnsi } from './ansi'

export type Severity = 'error' | 'warning'

export type Diagnostic = { file: string; line: number; col: number; code: string; message: string; severity: Severity }

export type TypecheckSummary = {
  tool: string
  errors: number
  warnings: number
  files: { file: string; count: number }[]
  first: Diagnostic[]
}

const FIRST_CAP = 20

const finish = (tool: string, diags: Diagnostic[], counts?: { errors?: number; warnings?: number }): TypecheckSummary => {
  const byFile = new Map<string, number>()
  for (const d of diags) byFile.set(d.file, (byFile.get(d.file) ?? 0) + 1)
  const files = [...byFile.entries()].map(([file, count]) => ({ file, count })).sort((a, b) => b.count - a.count)
  return {
    tool,
    errors: counts?.errors ?? diags.filter(d => d.severity === 'error').length,
    warnings: counts?.warnings ?? diags.filter(d => d.severity === 'warning').length,
    files,
    first: diags.slice(0, FIRST_CAP),
  }
}

const TSC_PAREN = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.*)$/
const TSC_PRETTY = /^(.+?):(\d+):(\d+)\s+-\s+(error|warning)\s+(TS\d+):\s+(.*)$/

const parseTsc = (lines: string[], command: string): TypecheckSummary | null => {
  const diags: Diagnostic[] = []
  for (const line of lines) {
    const m = TSC_PAREN.exec(line) ?? TSC_PRETTY.exec(line)
    if (m) diags.push({ file: m[1]!, line: +m[2]!, col: +m[3]!, code: m[5]!, message: m[6]!.trim(), severity: m[4] as Severity })
  }
  const tool = /vue-tsc/.test(command) ? 'vue-tsc' : 'tsc'
  if (diags.length > 0) {
    const found = lines.map(l => /^Found (\d+) errors?/.exec(l)).find(Boolean)
    return finish(tool, diags, found ? { errors: +found[1]! } : undefined)
  }
  if (/\b(?:vue-)?tsc\b/.test(command) && lines.every(l => l.trim() === '' || /^Found 0 errors/.test(l.trim()))) return finish(tool, [])
  return null
}

const parseEslintStylish = (lines: string[]): TypecheckSummary | null => {
  const diags: Diagnostic[] = []
  let file = ''
  for (const line of lines) {
    const m = /^\s+(\d+):(\d+)\s+(error|warning)\s+(.*?)(?:\s{2,}([@\w/.-]+))?\s*$/.exec(line)
    if (m && file) {
      diags.push({ file, line: +m[1]!, col: +m[2]!, code: m[5] ?? '', message: m[4]!.trim(), severity: m[3] as Severity })
    } else if (/^\S/.test(line) && !/^✖|^\d+ problem/.test(line) && line.trim() !== '') file = line.trim()
  }
  const sum = lines.map(l => /^✖\s+(\d+) problems? \((\d+) errors?, (\d+) warnings?\)/.exec(l)).find(Boolean)
  if (diags.length === 0 && !sum) return null
  return finish('eslint', diags, sum ? { errors: +sum[2]!, warnings: +sum[3]! } : undefined)
}

const parseEslintUnix = (lines: string[]): TypecheckSummary | null => {
  const diags: Diagnostic[] = []
  for (const line of lines) {
    const m = /^(.+?):(\d+):(\d+):\s+(.*?)\s+\[(Error|Warning)\/([^\]]+)\]\s*$/.exec(line)
    if (m) diags.push({ file: m[1]!, line: +m[2]!, col: +m[3]!, code: m[6]!, message: m[4]!, severity: m[5] === 'Error' ? 'error' : 'warning' })
  }
  return diags.length > 0 ? finish('eslint', diags) : null
}

const parseMypy = (lines: string[]): TypecheckSummary | null => {
  const diags: Diagnostic[] = []
  for (const line of lines) {
    const m = /^(.+?\.pyi?):(\d+)(?::(\d+))?:\s+(error|warning):\s+(.*?)(?:\s+\[([\w-]+)\])?\s*$/.exec(line)
    if (m) diags.push({ file: m[1]!, line: +m[2]!, col: +(m[3] ?? 0), code: m[6] ?? '', message: m[5]!, severity: m[4] as Severity })
  }
  const found = lines.map(l => /^Found (\d+) errors? in (\d+) files?/.exec(l)).find(Boolean)
  if (diags.length > 0) return finish('mypy', diags, found ? { errors: +found[1]! } : undefined)
  if (lines.some(l => /^Success: no issues found/.test(l))) return finish('mypy', [])
  return null
}

const parsePyright = (lines: string[]): TypecheckSummary | null => {
  const diags: Diagnostic[] = []
  for (const line of lines) {
    const m = /^\s*(.+?\.pyi?):(\d+):(\d+)\s+-\s+(error|warning):\s+(.*?)(?:\s+\((\w+)\))?\s*$/.exec(line)
    if (m) diags.push({ file: m[1]!, line: +m[2]!, col: +m[3]!, code: m[6] ?? '', message: m[5]!, severity: m[4] as Severity })
  }
  const sum = lines.map(l => /^(\d+) errors?, (\d+) warnings?/.exec(l)).find(Boolean)
  if (diags.length === 0 && !sum) return null
  return finish('pyright', diags, sum ? { errors: +sum[1]!, warnings: +sum[2]! } : undefined)
}

export const parseTypecheck = (output: string, command = ''): TypecheckSummary | null => {
  const lines = stripAnsi(output).split('\n').map(l => l.replace(/\r$/, ''))
  if (/\bmypy\b/.test(command)) return parseMypy(lines)
  if (/\bpyright\b/.test(command)) return parsePyright(lines)
  if (/\beslint\b/.test(command)) return parseEslintStylish(lines) ?? parseEslintUnix(lines)
  return parseTsc(lines, command) ?? parseMypy(lines) ?? parsePyright(lines) ?? parseEslintUnix(lines) ?? parseEslintStylish(lines)
}
