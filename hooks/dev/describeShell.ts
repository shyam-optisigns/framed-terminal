import { isLoopHeader, isReadOnlyCommand, segmentWords, splitSegments, stripLoopWords } from './shell'
import { shortPath } from './places'
import type { Places } from './places'

const wordSet = (list: string): Set<string> => new Set(list.split(' '))

const NOISE = wordSet('cd echo export printf pwd set test [ true false sleep read exit')
const BLOCK_END = wordSet('done fi esac } )')

const TAKES_VALUE: Record<string, Set<string>> = {
  grep: wordSet('-A -B -C -m -e -f --max-count --include --exclude --exclude-dir'),
  rg: wordSet('-A -B -C -m -e -f -g -t -T --type --glob --max-count --max-depth'),
  tree: wordSet('-L -P -I'),
  head: wordSet('-n -c'),
  tail: wordSet('-n -c'),
  gh: wordSet('-R --repo --hostname -q --jq --json -L --limit -s --state -A --author -l --label'),
}

type Step = { name: string; args: string[]; piped: boolean }
type Parsed = { steps: Step[]; env: Map<string, string> }

const parseCommand = (command: string): Parsed => {
  const steps: Step[] = []
  const env = new Map<string, string>()
  for (const seg of splitSegments(command)) {
    const words = segmentWords(seg.text)
    if (isLoopHeader(words)) continue
    const rest = stripLoopWords(words)
    if (rest.length === 0 || BLOCK_END.has(rest[0]!)) continue
    const at = rest.findIndex(w => !/^[A-Za-z_]\w*=/.test(w))
    for (const w of at < 0 ? rest : rest.slice(0, at)) {
      const eq = w.indexOf('=')
      env.set(w.slice(0, eq), w.slice(eq + 1))
    }
    if (at < 0) continue
    steps.push({ name: rest[at]!.split('/').pop()!, args: rest.slice(at + 1), piped: seg.op === '|' || seg.op === '|&' })
  }
  return { steps, env }
}

export const programsOf = (command: string, limit = 3): string[] => {
  const unique = [...new Set(parseCommand(command).steps.map(s => s.name).filter(n => !NOISE.has(n)))]
  return unique.length > limit ? [...unique.slice(0, limit), '…'] : unique
}

const operands = (name: string, args: string[]): string[] => {
  const skip = TAKES_VALUE[name]
  const found: string[] = []
  let k = 0
  while (k < args.length) {
    const word = args[k++]!
    if (skip?.has(word)) k++
    else if (word[0] !== '-') found.push(word)
  }
  return found
}

type Ctx = { name: string; args: string[]; ops: string[]; places: Places }

const named = (ctx: Ctx, list: string[] = ctx.ops): string => list.map(f => shortPath(f, ctx.places)).join(', ')
const orDot = (ctx: Ctx): string => (ctx.ops.length > 0 ? named(ctx) : '.')
const hasFlag = (args: string[], letter: string): boolean => args.some(a => new RegExp(`^-[A-Za-z]*${letter}`).test(a))

const lineCount = (args: string[]): number | null => {
  for (let k = 0; k < args.length; k++) {
    const a = args[k]!
    let raw: string | undefined
    if (a === '-n' || a === '--lines') raw = args[k + 1]
    else if (a.startsWith('--lines=')) raw = a.slice('--lines='.length)
    else if (/^-n./.test(a)) raw = a.slice(2)
    else if (/^-\d+$/.test(a)) raw = a.slice(1)
    else continue
    return /^\d+$/.test(raw ?? '') ? Number(raw) : null
  }
  return 10
}

const readFiles = (c: Ctx) => (c.ops.length > 0 ? `Read ${named(c)}` : undefined)

const readHead = (c: Ctx) => {
  const files = c.ops.filter(a => !/^[+-]?\d+$/.test(a))
  if (files.length === 0) return undefined
  const n = lineCount(c.args)
  return n === null ? `Read start of ${named(c, files)}` : `Read ${named(c, files)} lines 1–${n}`
}

const readTail = (c: Ctx) => {
  const files = c.ops.filter(a => !/^[+-]?\d+$/.test(a))
  if (files.length === 0) return undefined
  const n = lineCount(c.args)
  const open = n === null || c.args.some(a => /^\+\d/.test(a))
  return `Read ${open ? 'end of' : `last ${n} lines of`} ${named(c, files)}`
}

const readSedRange = (c: Ctx) => {
  const span = c.args.map(a => /^(\d+)(?:,(\d+))?p$/.exec(a)).find(m => m !== null)
  const files = c.ops.filter(a => !/^\d+(?:,\d+)?p$/.test(a))
  if (!span || files.length === 0) return undefined
  return `Read ${named(c, files)} lines ${span[1]}${span[2] ? `–${span[2]}` : ''}`
}

const search = (c: Ctx) => {
  if (c.name === 'rg' && c.args.includes('--files')) return `Listed ${orDot(c)}`
  const flagged = c.args.indexOf('-e')
  const pattern = flagged >= 0 ? c.args[flagged + 1] : c.ops[0]
  if (pattern === undefined) return undefined
  const where = flagged >= 0 ? c.ops : c.ops.slice(1)
  return `Searched ${where.length > 0 ? named(c, where) : '.'} for "${pattern}"`
}

const count = (c: Ctx) => {
  if (c.ops.length === 0) return undefined
  const unit = hasFlag(c.args, 'l') ? 'lines' : hasFlag(c.args, 'w') ? 'words' : hasFlag(c.args, 'c') ? 'bytes' : ''
  return unit ? `Counted ${unit} in ${named(c)}` : `Counted ${named(c)}`
}

const locate = (c: Ctx) => {
  const root = c.name === 'find' ? c.args.find(a => a[0] !== '-') : undefined
  return `Found files in ${root !== undefined ? shortPath(root, c.places) : '.'}`
}

const git = (c: Ctx) => {
  const OPTION_WITH_VALUE = wordSet('-C -c --git-dir --work-tree')
  let k = 0
  while (k < c.args.length && c.args[k]![0] === '-') k += OPTION_WITH_VALUE.has(c.args[k]!) ? 2 : 1
  const sub = c.args[k]
  if (sub === undefined) return undefined
  const fixed: Record<string, string> = { status: 'Checked git status', branch: 'Listed git branches', 'ls-files': 'Listed git files' }
  return fixed[sub] ?? `Read git ${sub}`
}

const github = (c: Ctx) => {
  const [area, action, target] = c.ops
  if (area === undefined) return undefined
  if (area === 'search') return `Searched GitHub ${action ?? ''}`.trim()
  if (area === 'api') return `Called GitHub API${action ? ` ${action}` : ''}`
  if (action === undefined) return undefined
  const num = target !== undefined ? /(\d+)\/?$/.exec(target)?.[1] : undefined
  const ref = num !== undefined ? ` #${num}` : target !== undefined ? ` ${target}` : ''
  const noun = area === 'pr' ? 'PR' : area
  const plural = area === 'pr' ? 'PRs' : `${area}s`
  const verbs: Record<string, string> = {
    view: `Read ${noun}${ref}`,
    diff: `Read ${noun}${ref} diff`,
    checks: `Checked ${noun}${ref}`,
    status: `Checked ${noun} status`,
    list: `Listed ${plural}`,
  }
  return verbs[action]
}

const DESCRIBERS: Record<string, (c: Ctx) => string | undefined> = {
  cat: readFiles,
  less: readFiles,
  nl: readFiles,
  bat: readFiles,
  head: readHead,
  tail: readTail,
  sed: readSedRange,
  ls: c => `Listed ${orDot(c)}`,
  tree: c => `Listed ${orDot(c)}`,
  grep: search,
  egrep: search,
  fgrep: search,
  rg: search,
  wc: count,
  find: locate,
  fd: locate,
  git,
  gh: github,
}

const substitute = (word: string, env: Map<string, string>): string =>
  word.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (whole, key: string) => env.get(key) ?? whole)

export const describeShell = (command: string, places: Places): string | undefined => {
  if (!isReadOnlyCommand(command)) return undefined
  const { steps, env } = parseCommand(command)
  const lines: string[] = []
  for (const step of steps) {
    if (step.piped) continue
    const args = step.args.map(a => substitute(a, env))
    if (args.some(a => /\$\{?[A-Za-z_(]/.test(a))) return undefined
    if (NOISE.has(step.name)) continue
    const line = DESCRIBERS[step.name]?.({ name: step.name, args, ops: operands(step.name, args), places })
    if (line === undefined) return undefined
    if (lines[lines.length - 1] !== line) lines.push(line)
  }
  return lines.length > 0 ? lines.join(' · ') : undefined
}
