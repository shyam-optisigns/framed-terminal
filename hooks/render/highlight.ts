export type TokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'number'
  | 'comment'
  | 'function'
  | 'type'
  | 'operator'
  | 'punct'
  | 'variable'
  | 'property'
  | 'tag'
  | 'attr'
  | 'meta'
  | 'command'
  | 'flag'

export type Token = { text: string; kind: TokenKind }

export const MAX_LINE = 2000

type Extra = readonly [RegExp, TokenKind]

type Spec = {
  kw: ReadonlySet<string>
  types?: ReadonlySet<string>
  ci?: boolean
  line: readonly string[]
  block?: readonly [string, string]
  quotes: string
  multi?: readonly string[]
  extra?: readonly Extra[]
  caps?: boolean
  keys?: boolean
}

const words = (s: string): ReadonlySet<string> => new Set(s.split(/\s+/).filter(Boolean))

const JS_KW = words(
  'abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in instanceof interface is keyof let namespace new null of override private protected public readonly return satisfies set static super switch this throw true try typeof undefined var void while with yield',
)
const JS_TYPES = words('string number boolean any unknown never object symbol bigint void Promise Array Record Partial Map Set')

const PY_KW = words(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self cls match case',
)
const GO_KW = words(
  'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota',
)
const GO_TYPES = words('string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float32 float64 bool byte rune error any')
const RUST_KW = words(
  'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
)
const RUST_TYPES = words('i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box')
const C_KW = words(
  'abstract as assert async await base bool boolean break byte case catch char checked class const constexpr continue data decimal default defer delete do double else enum explicit export extends extern false final finally float for foreach fun func function get goto guard if implements import in inline instanceof int interface internal is lateinit let lazy long namespace native new nil null object open operator out override package private protected public readonly ref register return sealed set short signed sizeof static struct super switch synchronized template this throw throws true try typedef typename typeof union unsafe unsigned using val var virtual void volatile when where while yield',
)
const RUBY_KW = words(
  'BEGIN END alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require require_relative include extend attr_accessor attr_reader attr_writer puts',
)
const PHP_KW = words(
  'abstract and array as break case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile extends final finally fn for foreach function global if implements include include_once instanceof interface isset list match namespace new null or print private protected public readonly require require_once return static switch throw trait true false try unset use var while xor yield',
)
const SQL_KW = words(
  'add all alter and as asc begin between by case check column commit constraint create cross database default delete desc distinct drop else end exists foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references replace returning right rollback select set table then top truncate union unique update values view when where with true false over partition',
)
const SQL_TYPES = words('int integer bigint smallint serial varchar char text boolean bool date time timestamp timestamptz numeric decimal float double json jsonb uuid')
const DOCKER_KW = words('from run cmd label maintainer expose env add copy entrypoint volume user workdir arg onbuild stopsignal healthcheck shell as')
const MAKE_KW = words('ifeq ifneq ifdef ifndef else endif define endef include -include sinclude export unexport override vpath')
const CONFIG_KW = words('true false null yes no on off True False Null ~')
const CSS_KW = words('important inherit initial unset none auto')

const NUM = /(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)[a-zA-Z%]*/y
const IDENT = /[A-Za-z_$][\w$]*/y
const OPER = /[+\-*/%=<>!&|^~?:@]+/y
const SPACE = /\s+/y
const PUNCT = '()[]{},;.'

const CLIKE = (kw: ReadonlySet<string>, over: Partial<Spec> = {}): Spec => ({
  kw,
  line: ['//'],
  block: ['/*', '*/'],
  quotes: '"\'',
  caps: true,
  ...over,
})

const JS_SPEC: Spec = { kw: JS_KW, types: JS_TYPES, line: ['//'], block: ['/*', '*/'], quotes: '"\'', multi: ['`'], caps: true, extra: [[/@[A-Za-z_]\w*/y, 'meta']] }

const SPECS: Record<string, Spec> = {
  js: JS_SPEC,
  json: { kw: words('true false null'), line: [], quotes: '"', keys: true },
  jsonc: { kw: words('true false null'), line: ['//'], block: ['/*', '*/'], quotes: '"', keys: true },
  python: {
    kw: PY_KW,
    line: ['#'],
    quotes: '"\'',
    multi: ['"""', "'''"],
    caps: true,
    extra: [[/@[A-Za-z_][\w.]*/y, 'meta']],
  },
  go: CLIKE(GO_KW, { types: GO_TYPES, multi: ['`'], quotes: '"\'' }),
  rust: CLIKE(RUST_KW, { types: RUST_TYPES, extra: [[/#!?\[[^\]]*\]/y, 'meta']] }),
  c: CLIKE(C_KW, { extra: [[/#\s*[a-z]+/y, 'meta']], multi: ['"""'] }),
  java: CLIKE(C_KW, { extra: [[/@[A-Za-z_]\w*/y, 'meta']], multi: ['"""'] }),
  ruby: { kw: RUBY_KW, line: ['#'], block: ['=begin', '=end'], quotes: '"\'', extra: [[/@@?[A-Za-z_]\w*/y, 'variable'], [/:[A-Za-z_]\w*[?!]?/y, 'variable']], caps: true },
  php: CLIKE(PHP_KW, { line: ['//', '#'], extra: [[/\$[A-Za-z_]\w*/y, 'variable']] }),
  sql: { kw: SQL_KW, types: SQL_TYPES, ci: true, line: ['--'], block: ['/*', '*/'], quotes: '\'"' },
  yaml: { kw: CONFIG_KW, line: ['#'], quotes: '"\'', extra: [[/[&*][A-Za-z_][\w-]*/y, 'meta']] },
  toml: { kw: CONFIG_KW, line: ['#', ';'], quotes: '"\'', multi: ['"""', "'''"] },
  css: {
    kw: CSS_KW,
    line: [],
    block: ['/*', '*/'],
    quotes: '"\'',
    extra: [
      [/#[0-9a-fA-F]{3,8}\b/y, 'number'],
      [/--[\w-]+/y, 'variable'],
      [/@[\w-]+/y, 'keyword'],
      [/[\w-]+(?=\s*:(?!:))/y, 'property'],
      [/[.#][\w-]+/y, 'type'],
    ],
  },
  dockerfile: {
    kw: DOCKER_KW,
    ci: true,
    line: ['#'],
    quotes: '"\'',
    extra: [
      [/\$\{?[A-Za-z_]\w*\}?/y, 'variable'],
      [/--[\w-]+/y, 'flag'],
    ],
  },
  makefile: {
    kw: MAKE_KW,
    line: ['#'],
    quotes: '"\'',
    extra: [
      [/\$[({][^)}\s]*[)}]/y, 'variable'],
      [/\$[@<^?*%]/y, 'variable'],
      [/\.[A-Z_]+(?=\s*:)/y, 'meta'],
      [/[A-Za-z0-9_./%-]+(?=\s*:(?!=))/y, 'function'],
    ],
  },
}

const ALIASES: Record<string, string> = {
  js: 'js', javascript: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', typescript: 'js', tsx: 'js', mts: 'js',
  json: 'json', jsonc: 'jsonc', json5: 'jsonc',
  python: 'python', py: 'python',
  go: 'go', golang: 'go',
  rust: 'rust', rs: 'rust',
  java: 'java', kotlin: 'java', kt: 'java', swift: 'java', cs: 'java', csharp: 'java', scala: 'java',
  c: 'c', cpp: 'c', 'c++': 'c', h: 'c', hpp: 'c', cc: 'c',
  ruby: 'ruby', rb: 'ruby',
  php: 'php',
  sql: 'sql',
  yaml: 'yaml', yml: 'yaml',
  toml: 'toml', ini: 'toml', conf: 'toml', cfg: 'toml', properties: 'toml', env: 'toml',
  css: 'css', scss: 'css', less: 'css',
  html: 'html', xml: 'html', svg: 'html', vue: 'html', xhtml: 'html',
  dockerfile: 'dockerfile', docker: 'dockerfile',
  makefile: 'makefile', make: 'makefile', mk: 'makefile',
  markdown: 'markdown', md: 'markdown', mdx: 'markdown',
  bash: 'bash', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', shellscript: 'bash',
  diff: 'diff', patch: 'diff',
}

export const canonicalLang = (lang: string | null | undefined): string => {
  if (!lang) return 'plain'
  const key = lang.trim().toLowerCase().split(/[\s{:]/)[0] ?? ''
  return ALIASES[key] ?? 'plain'
}

const EXT_LANG: Record<string, string> = {
  ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx', mjs: 'js', cjs: 'js', mts: 'ts', json: 'json', jsonc: 'jsonc',
  py: 'python', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', cs: 'cs',
  rb: 'ruby', php: 'php', sql: 'sql', yaml: 'yaml', yml: 'yaml', toml: 'toml', ini: 'ini', css: 'css', scss: 'scss',
  html: 'html', xml: 'xml', svg: 'svg', vue: 'vue', md: 'markdown', mdx: 'markdown', sh: 'bash', bash: 'bash', zsh: 'zsh', mk: 'makefile',
}

export const langOfPath = (path: string): string | null => {
  const base = (path.split(/[\\/]/).pop() ?? '').toLowerCase()
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return 'dockerfile'
  if (base === 'makefile' || base === 'gnumakefile') return 'makefile'
  const dot = base.lastIndexOf('.')
  if (dot < 0) return null
  return EXT_LANG[base.slice(dot + 1)] ?? null
}

const push = (out: Token[], text: string, kind: TokenKind): void => {
  if (text === '') return
  const last = out[out.length - 1]
  if (last && last.kind === kind) last.text += text
  else out.push({ text, kind })
}

const stringEnd = (line: string, from: number, quote: string): number => {
  let i = from
  while (i < line.length) {
    const c = line[i]
    if (c === '\\') i += 2
    else if (c === quote) return i + 1
    else i++
  }
  return -1
}

const delimEnd = (line: string, from: number, delim: string): number => {
  let i = from
  while (i < line.length) {
    if (line[i] === '\\') i += 2
    else if (line.startsWith(delim, i)) return i + delim.length
    else i++
  }
  return -1
}

const match = (re: RegExp, line: string, at: number): string | null => {
  re.lastIndex = at
  const m = re.exec(line)
  return m ? m[0] : null
}

const scan = (line: string, spec: Spec, state: string | null, out: Token[]): string | null => {
  const n = line.length
  let i = 0
  if (state !== null) {
    const isBlock = state === 'block'
    const end = isBlock ? line.indexOf((spec.block as readonly [string, string])[1]) : delimEnd(line, 0, state.slice(2))
    const kind: TokenKind = isBlock ? 'comment' : 'string'
    if (end === -1) {
      push(out, line, kind)
      return state
    }
    const stop = isBlock ? end + (spec.block as readonly [string, string])[1].length : end
    push(out, line.slice(0, stop), kind)
    i = stop
    state = null
  }
  while (i < n) {
    const c = line[i] as string
    const space = match(SPACE, line, i)
    if (space !== null) {
      push(out, space, 'plain')
      i += space.length
      continue
    }
    const lc = spec.line.find(p => line.startsWith(p, i))
    if (lc !== undefined) {
      push(out, line.slice(i), 'comment')
      return null
    }
    if (spec.block && line.startsWith(spec.block[0], i)) {
      const end = line.indexOf(spec.block[1], i + spec.block[0].length)
      if (end === -1) {
        push(out, line.slice(i), 'comment')
        return 'block'
      }
      const stop = end + spec.block[1].length
      push(out, line.slice(i, stop), 'comment')
      i = stop
      continue
    }
    const multi = spec.multi?.find(d => line.startsWith(d, i))
    if (multi !== undefined) {
      const end = delimEnd(line, i + multi.length, multi)
      if (end === -1) {
        push(out, line.slice(i), 'string')
        return `m:${multi}`
      }
      push(out, line.slice(i, end), 'string')
      i = end
      continue
    }
    if (spec.quotes.includes(c)) {
      const end = stringEnd(line, i + 1, c)
      const stop = end === -1 ? n : end
      const isKey = spec.keys === true && /^\s*:/.test(line.slice(stop))
      push(out, line.slice(i, stop), isKey ? 'property' : 'string')
      i = stop
      continue
    }
    let hit = false
    if (spec.extra) {
      for (const [re, kind] of spec.extra) {
        const m = match(re, line, i)
        if (m !== null && m.length > 0) {
          push(out, m, kind)
          i += m.length
          hit = true
          break
        }
      }
    }
    if (hit) continue
    const num = match(NUM, line, i)
    if (num !== null && /\d/.test(c)) {
      push(out, num, 'number')
      i += num.length
      continue
    }
    const id = match(IDENT, line, i)
    if (id !== null) {
      const key = spec.ci ? id.toLowerCase() : id
      const prev = out[out.length - 1]
      const afterDot = prev !== undefined && prev.kind === 'punct' && prev.text.endsWith('.')
      let rest = i + id.length
      while (rest < n && (line[rest] === ' ' || line[rest] === '\t')) rest++
      const call = line[rest] === '('
      let kind: TokenKind = 'plain'
      if (!afterDot && spec.kw.has(key)) kind = 'keyword'
      else if (spec.types?.has(id) || spec.types?.has(key)) kind = 'type'
      else if (call) kind = 'function'
      else if (afterDot) kind = 'property'
      else if (spec.caps && /^[A-Z][a-z0-9]/.test(id)) kind = 'type'
      push(out, id, kind)
      i += id.length
      continue
    }
    const op = match(OPER, line, i)
    if (op !== null) {
      push(out, op, 'operator')
      i += op.length
      continue
    }
    push(out, c, PUNCT.includes(c) ? 'punct' : 'plain')
    i++
  }
  return state
}

const BASH_KW = words('if then else elif fi for while until do done case esac in function select time export local readonly declare unset source alias return exit set trap')
const BASH_RESTART = words('then do else elif { ( ! if while until')

const bashLine = (line: string, state: string | null, out: Token[]): string | null => {
  const n = line.length
  let i = 0
  let expectCmd = state === null
  if (state !== null) {
    const q = state === 'dq' ? '"' : "'"
    const end = q === '"' ? stringEnd(line, 0, q) : line.indexOf("'") === -1 ? -1 : line.indexOf("'") + 1
    if (end === -1) {
      push(out, line, 'string')
      return state
    }
    push(out, line.slice(0, end), 'string')
    i = end
    expectCmd = false
  }
  while (i < n) {
    const c = line[i] as string
    const space = match(SPACE, line, i)
    if (space !== null) {
      push(out, space, 'plain')
      i += space.length
      continue
    }
    if (c === '#' && (i === 0 || /\s/.test(line[i - 1] as string))) {
      push(out, line.slice(i), 'comment')
      return null
    }
    if (c === '"' || c === "'") {
      const end = c === '"' ? stringEnd(line, i + 1, c) : line.indexOf("'", i + 1) === -1 ? -1 : line.indexOf("'", i + 1) + 1
      if (end === -1) {
        push(out, line.slice(i), 'string')
        return c === '"' ? 'dq' : 'sq'
      }
      push(out, line.slice(i, end), 'string')
      i = end
      expectCmd = false
      continue
    }
    if (c === '$' && expectCmd && i === 0 && line[1] === ' ') {
      push(out, c, 'punct')
      i++
      continue
    }
    const v = match(/\$(?:\{[^}]*\}?|\([^)]*\)?|[A-Za-z_]\w*|[0-9@#?$!*-])/y, line, i)
    if (v !== null) {
      push(out, v, 'variable')
      i += v.length
      expectCmd = false
      continue
    }
    const sep = match(/\|\|?|&&|&|;;?|>>?|<<?|[<>]&?\d*/y, line, i)
    if (sep !== null) {
      push(out, sep, 'operator')
      i += sep.length
      if (/^(\|\|?|&&|&|;;?)$/.test(sep)) expectCmd = true
      continue
    }
    if (c === '(' || c === ')' || c === '{' || c === '}' || c === '[' || c === ']') {
      push(out, c, 'punct')
      i++
      if (c === '(' || c === '{') expectCmd = true
      continue
    }
    const word = match(/[^\s"'|&;<>(){}[\]$#]+/y, line, i)
    if (word === null) {
      push(out, c, 'plain')
      i++
      continue
    }
    i += word.length
    const assign = /^([A-Za-z_]\w*)(\+?=)/.exec(word)
    if (assign && expectCmd) {
      push(out, assign[1] as string, 'variable')
      push(out, assign[2] as string, 'operator')
      push(out, word.slice(assign[0].length), /^\d+$/.test(word.slice(assign[0].length)) ? 'number' : 'plain')
      continue
    }
    if (BASH_KW.has(word)) {
      push(out, word, 'keyword')
      expectCmd = BASH_RESTART.has(word)
      continue
    }
    if (expectCmd) {
      push(out, word, 'command')
      expectCmd = false
      continue
    }
    if (word.startsWith('-') && word.length > 1) push(out, word, 'flag')
    else if (/^\d+$/.test(word)) push(out, word, 'number')
    else push(out, word, 'plain')
  }
  return state
}

const htmlLine = (line: string, state: string | null, out: Token[]): string | null => {
  const n = line.length
  let i = 0
  let st = state
  while (i < n) {
    if (st === 'comment') {
      const end = line.indexOf('-->', i)
      if (end === -1) {
        push(out, line.slice(i), 'comment')
        return 'comment'
      }
      push(out, line.slice(i, end + 3), 'comment')
      i = end + 3
      st = null
      continue
    }
    if (st === 'tag') {
      const c = line[i] as string
      const space = match(SPACE, line, i)
      if (space !== null) {
        push(out, space, 'plain')
        i += space.length
      } else if (c === '>' || line.startsWith('/>', i) || line.startsWith('?>', i)) {
        const len = c === '>' ? 1 : 2
        push(out, line.slice(i, i + len), 'tag')
        i += len
        st = null
      } else if (c === '"' || c === "'") {
        const end = stringEnd(line, i + 1, c)
        const stop = end === -1 ? n : end
        push(out, line.slice(i, stop), 'string')
        i = stop
      } else if (c === '=') {
        push(out, c, 'operator')
        i++
      } else {
        const attr = match(/[^\s=>"'/]+/y, line, i)
        if (attr === null) {
          push(out, c, 'plain')
          i++
        } else {
          push(out, attr, 'attr')
          i += attr.length
        }
      }
      continue
    }
    if (line.startsWith('<!--', i)) {
      st = 'comment'
      push(out, '<!--', 'comment')
      i += 4
      continue
    }
    const open = match(/<[/!?]?[A-Za-z][\w:.-]*|<!DOCTYPE|<\/?>/iy, line, i)
    if (open !== null) {
      push(out, open, 'tag')
      i += open.length
      st = 'tag'
      continue
    }
    const ent = match(/&[#\w]+;/y, line, i)
    if (ent !== null) {
      push(out, ent, 'number')
      i += ent.length
      continue
    }
    const next = line.slice(i + 1).search(/[<&]/)
    const stop = next === -1 ? n : i + 1 + next
    push(out, line.slice(i, stop), 'plain')
    i = stop
  }
  return st
}

const markdownLine = (line: string, state: string | null, out: Token[]): string | null => {
  if (/^\s*(```|~~~)/.test(line)) {
    push(out, line, 'meta')
    return state === 'fence' ? null : 'fence'
  }
  if (state === 'fence') {
    push(out, line, 'string')
    return state
  }
  if (/^#{1,6}\s/.test(line)) {
    push(out, line, 'function')
    return null
  }
  if (/^\s*>/.test(line)) {
    push(out, line, 'comment')
    return null
  }
  if (/^\s*([-*+]|\d+\.)\s/.test(line)) {
    const m = /^\s*([-*+]|\d+\.)/.exec(line) as RegExpExecArray
    push(out, m[0], 'keyword')
    return inlineMd(line.slice(m[0].length), out)
  }
  return inlineMd(line, out)
}

const inlineMd = (line: string, out: Token[]): null => {
  const re = /`[^`]*`|\[[^\]]*\]\([^)]*\)|\*\*[^*]+\*\*/g
  let last = 0
  for (const m of line.matchAll(re)) {
    const at = m.index ?? 0
    push(out, line.slice(last, at), 'plain')
    const t = m[0]
    push(out, t, t.startsWith('`') ? 'string' : t.startsWith('[') ? 'attr' : 'keyword')
    last = at + t.length
  }
  push(out, line.slice(last), 'plain')
  return null
}

const KEY_CHAR = /[A-Za-z0-9_.\-/ ]/

const configKey = (line: string): [string, string, string, string] | null => {
  let i = 0
  while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i++
  if (line[i] === '-' && (line[i + 1] === ' ' || line[i + 1] === '\t')) {
    i++
    while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i++
  }
  const indent = line.slice(0, i)
  const start = i
  const quote = line[i]
  if (quote === '"' || quote === "'") {
    const end = line.indexOf(quote, i + 1)
    if (end < 0) return null
    i = end + 1
  } else {
    while (i < line.length && KEY_CHAR.test(line[i] as string)) i++
  }
  if (i === start) return null
  let keyEnd = i
  while (keyEnd > start && line[keyEnd - 1] === ' ') keyEnd--
  if (keyEnd === start) return null
  let j = i
  while (j < line.length && (line[j] === ' ' || line[j] === '\t')) j++
  const op = line[j]
  if (op !== ':' && op !== '=') return null
  const next = line[j + 1]
  if (next === '=') return null
  return [indent, line.slice(start, keyEnd), line.slice(keyEnd, j), op]
}
const SECTION = /^\s*\[[^\]]*\]\s*$/

const configLine = (line: string, spec: Spec, state: string | null, out: Token[], lang: string): string | null => {
  if (state === null) {
    if (lang !== 'yaml' && SECTION.test(line)) {
      push(out, line, 'meta')
      return null
    }
    if (lang === 'yaml' && /^(---|\.\.\.)\s*$/.test(line)) {
      push(out, line, 'meta')
      return null
    }
    const m = configKey(line)
    if (m && !/^\s*#/.test(line)) {
      push(out, m[0], 'plain')
      push(out, m[1], 'property')
      push(out, m[2], 'plain')
      push(out, m[3], 'operator')
      return scan(line.slice(m[0].length + m[1].length + m[2].length + 1), spec, null, out)
    }
  }
  return scan(line, spec, state, out)
}

const plainLine = (line: string, out: Token[]): void => push(out, line, 'plain')

export const tokenize = (source: string, lang: string | null | undefined): Token[][] => {
  const canon = canonicalLang(lang)
  const lines = source.split('\n')
  const result: Token[][] = []
  let state: string | null = null
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li] as string
    const out: Token[] = []
    if (line.length > MAX_LINE || canon === 'plain' || canon === 'diff') plainLine(line, out)
    else if (canon === 'bash') state = bashLine(line, state, out)
    else if (canon === 'html') state = htmlLine(line, state, out)
    else if (canon === 'markdown') state = markdownLine(line, state, out)
    else if (canon === 'yaml' || canon === 'toml') state = configLine(line, SPECS[canon] as Spec, state, out, canon)
    else state = scan(line, SPECS[canon] as Spec, state, out)
    result.push(out)
  }
  return result
}

const BASH_START =
  /^(?:sudo\s+)?(?:npm|npx|pnpm|yarn|bun|bunx|git|cd|ls|cat|echo|curl|wget|docker|kubectl|brew|pip3?|python3?|node|make|export|mkdir|rm|cp|mv|chmod|chown|grep|sed|awk|ssh|scp|apt(?:-get)?|cargo|source|touch|tar|kill|ps|tail|head|find|which|open|tsc|deno|terraform|helm|gh|glab|go\s+(?:run|build|test|mod|get|install))\b/
const STACK_RE = /^\s+at\s+\S+.*(?:\(.*:\d+(?::\d+)?\)|:\d+(?::\d+)?)\s*$|^Traceback \(most recent call last\)|^\s+File ".*", line \d+|^goroutine \d+|^panic:|^\s*\d+:\s+0x[0-9a-f]+/m

const nonEmpty = (source: string): string[] => source.split('\n').filter(l => l.trim() !== '')

const looksJson = (source: string): boolean => {
  const t = source.trim()
  if (t.length < 2 || t.length > 2_000_000) return false
  const a = t[0]
  const z = t[t.length - 1]
  if (!((a === '{' && z === '}') || (a === '[' && z === ']'))) return false
  try {
    JSON.parse(t)
    return true
  } catch {
    return false
  }
}

export const guessLang = (source: string): string | null => {
  const head = source.slice(0, 20000)
  const lines = nonEmpty(head)
  if (lines.length === 0) return null
  const first = lines[0]!.trim()
  const share = (re: RegExp, min = 0.6): boolean => lines.filter(l => re.test(l)).length / lines.length >= min
  if (/^#!.*\b(?:ba|z|da|k|fi)?sh\b|^#!\/usr\/bin\/env\s+(?:ba|z)?sh\b/.test(first)) return 'bash'
  if (/^#!.*python/.test(first)) return 'python'
  if (/^#!.*\bnode\b|^#!.*\bbun\b|^#!.*\bdeno\b/.test(first)) return 'js'
  if (looksJson(source)) return 'json'
  if (STACK_RE.test(head) && !/^\s*(?:def|class|function|const|import)\b/m.test(head)) return null
  if (/^(?:@@ .* @@|\+\+\+ |--- (?:a\/|\S)|diff --git |index [0-9a-f]+\.\.)/m.test(head) && /^@@|^\+\+\+ |^diff --git/m.test(head)) return 'diff'
  if (/^(?:\$|❯|➜|%)\s+\S/.test(first) || (/^>\s+\S/.test(first) && BASH_START.test(first.slice(1).trim()))) return 'bash'
  if (/^package\s+\w+\s*$/m.test(head) && /^func\s/m.test(head)) return 'go'
  if (/^package main\b/m.test(head) || /^func\s+(?:\(\w+\s+\*?\w+\)\s+)?\w+\(/m.test(head)) return 'go'
  if (/^\s*(?:pub\s+)?fn\s+\w+|\blet\s+mut\s+\w|^\s*impl\b(?:<[^>]*>)?\s+\w+|^use\s+\w+::/m.test(head)) return 'rust'
  if (/^\s*def\s+\w+\s*\(.*\)\s*(?:->\s*[^:]+)?:\s*$|^from\s+[\w.]+\s+import\s+|^import\s+\w+(?:\s*,\s*\w+)*\s*$|^\s*class\s+\w+(?:\([^)]*\))?:\s*$|^\s*elif\s.*:\s*$/m.test(head)) return 'python'
  if (/^\s*(?:SELECT\b[\s\S]+\bFROM\b|INSERT\s+INTO\b|CREATE\s+(?:TABLE|INDEX|VIEW|UNIQUE)\b|ALTER\s+TABLE\b|DELETE\s+FROM\b|UPDATE\s+\w+\s+SET\b|WITH\s+\w+\s+AS\s*\()/i.test(head)) return 'sql'
  if (/^\s*<(?:!DOCTYPE|html|head|body|div|span|p|a|ul|ol|li|table|section|template|script|style|svg|img|form|button|input|h[1-6])\b[^>]*>/i.test(head) && /<\/\w+>|\/>/.test(head)) return 'html'
  if (/^\s*(?:import\s+(?:type\s+)?(?:[\w*{}\s,]+\s+from\s+)?['"]|export\s+(?:default\s+|const\s+|function\s+|type\s+|interface\s+|class\s+|async\s+)|(?:const|let|var)\s+[\w{[\]},\s]+\s*=|interface\s+\w+\s*(?:<[^>]*>)?\s*(?:extends\s+[^{]+)?\{|type\s+\w+\s*(?:<[^>]*>)?\s*=|(?:async\s+)?function\s*\*?\s*\w*\s*\()/m.test(head) || /=>\s*[{(\w]/.test(head)) return 'ts'
  if (/^\s*\[[\w.\-"' ]+\]\s*$/m.test(head) && share(/^\s*(?:\[[\w.\-"' ]+\]|[\w.\-"']+\s*=\s*\S.*|#.*)$/, 0.8)) return 'toml'
  if (lines.length >= 3 && share(/^[\w.\-"']+\s*=\s*\S.*$/, 0.8) && !/[;{}]\s*$/.test(first) && !/^\w+\s*=\s*\w+\(/.test(first)) return 'toml'
  if (lines.length >= 2 && share(/^\s*(?:-\s+)?[\w.\-"'/]+:(?:\s+\S.*|\s*)$|^\s*-\s+\S.*$|^\s*#.*$/, 0.8) && lines.some(l => /^\s*[\w.\-"'/]+:(?:\s|$)/.test(l))) return 'yaml'
  if (BASH_START.test(first) || share(/^(?:sudo\s+)?(?:[A-Z_]+=\S+\s+)*[a-z][\w.-]*\s+-{1,2}[\w-]+/, 0.6)) return 'bash'
  return null
}
