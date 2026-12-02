export type ShellOp = '|' | '&&' | '||' | ';' | '&' | '|&' | ''

export type ShellSegment = { text: string; op: ShellOp; body?: string; bg?: boolean }

export type Danger = { level: 'high' | 'medium'; reason: string }

type Scan = { words: string[]; writes: boolean }

const isSpace = (c: string): boolean => c === ' ' || c === '\t'

export const splitSegments = (command: string): ShellSegment[] => {
  const out: ShellSegment[] = []
  let cur = ''
  let body = ''
  let op: ShellOp = ''
  let quote = ''
  let depth = 0
  const pending: { word: string; strip: boolean }[] = []
  const push = (next: ShellOp): void => {
    const t = cur.trim()
    if (t !== '') out.push({ text: t, op, body: body === '' ? undefined : body, bg: next === '&' ? true : undefined })
    cur = ''
    body = ''
    op = next
  }
  const n = command.length
  for (let i = 0; i < n; i++) {
    const c = command[i]!
    if (quote === "'") {
      cur += c
      if (c === "'") quote = ''
      continue
    }
    if (quote === '"' || quote === '`') {
      cur += c
      if (c === '\\' && i + 1 < n) cur += command[++i]!
      else if (c === quote) quote = ''
      else if (quote === '"' && c === '$' && command[i + 1] === '(') {
        cur += command[++i]!
        depth++
      }
      continue
    }
    if (c === '\\' && i + 1 < n) {
      cur += c + command[++i]!
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c
      cur += c
      continue
    }
    if (c === '$' && command[i + 1] === '(') {
      cur += '$('
      i++
      depth++
      continue
    }
    if (depth > 0) {
      cur += c
      if (c === '(') depth++
      else if (c === ')') depth--
      else if (c === "'" ) {
        const end = command.indexOf("'", i + 1)
        if (end > 0) {
          cur += command.slice(i + 1, end + 1)
          i = end
        }
      }
      continue
    }
    if (c === '<' && command[i + 1] === '<' && command[i + 2] !== '<') {
      const m = command.slice(i).match(/^<<(-?)\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_][\w]*))/)
      if (m) {
        pending.push({ word: (m[2] ?? m[3] ?? m[4])!, strip: m[1] === '-' })
        cur += m[0]
        i += m[0].length - 1
        continue
      }
    }
    if (c === '\n') {
      if (pending.length > 0) {
        const lines = command.slice(i + 1).split('\n')
        let consumed = 0
        let acc = ''
        for (const p of pending) {
          while (consumed < lines.length) {
            const line = lines[consumed]!
            consumed++
            const cmp = p.strip ? line.replace(/^\t+/, '') : line
            if (cmp === p.word) break
            acc += line + '\n'
          }
        }
        pending.length = 0
        body += acc
        i += lines.slice(0, consumed).reduce((s, l) => s + l.length + 1, 0)
        push(';')
        continue
      }
      push(';')
      continue
    }
    if (c === '|') {
      if (command[i + 1] === '|') {
        i++
        push('||')
      } else if (command[i + 1] === '&') {
        i++
        push('|&')
      } else push('|')
      continue
    }
    if (c === '&') {
      if (command[i + 1] === '&') {
        i++
        push('&&')
        continue
      }
      const prev = cur[cur.length - 1]
      if (prev === '>' || prev === '<' || command[i + 1] === '>') {
        cur += c
        continue
      }
      push('&')
      continue
    }
    if (c === ';') {
      push(';')
      continue
    }
    cur += c
  }
  push('')
  return out
}

export const splitShell = (command: string): string[] => splitSegments(command).map(s => s.text)

const scanSegment = (text: string): Scan => {
  const words: string[] = []
  let cur = ''
  let has = false
  let quote = ''
  let depth = 0
  let writes = false
  const flush = (): void => {
    if (has) words.push(cur)
    cur = ''
    has = false
  }
  const n = text.length
  for (let i = 0; i < n; i++) {
    const c = text[i]!
    if (quote === "'") {
      if (c === "'") quote = ''
      else cur += c
      continue
    }
    if (quote === '"') {
      if (c === '\\' && i + 1 < n) {
        const d = text[++i]!
        cur += d === '"' || d === '\\' || d === '$' || d === '`' ? d : '\\' + d
      } else if (c === '"') quote = ''
      else cur += c
      continue
    }
    if (quote === '`') {
      cur += c
      if (c === '`') quote = ''
      continue
    }
    if (depth > 0) {
      cur += c
      if (c === '(') depth++
      else if (c === ')') depth--
      continue
    }
    if (c === '\\' && i + 1 < n) {
      cur += text[++i]!
      has = true
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      has = true
      continue
    }
    if (c === '`') {
      quote = c
      cur += c
      has = true
      continue
    }
    if (c === '$' && text[i + 1] === '(') {
      cur += '$('
      i++
      depth++
      has = true
      continue
    }
    if (isSpace(c)) {
      flush()
      continue
    }
    if (c === '>') {
      if (/^\d+$/.test(cur) && has) {
        cur = ''
        has = false
      } else flush()
      let j = i + 1
      if (text[j] === '>') j++
      if (text[j] === '&') {
        j++
        while (j < n && /[\d-]/.test(text[j]!)) j++
        i = j - 1
        continue
      }
      while (j < n && isSpace(text[j]!)) j++
      let k = j
      while (k < n && !isSpace(text[k]!) && !/[;|&<>]/.test(text[k]!)) k++
      const target = text.slice(j, k).replace(/^["']|["']$/g, '')
      if (target !== '/dev/null') writes = true
      i = k - 1
      continue
    }
    cur += c
    has = true
  }
  flush()
  return { words, writes }
}

export const substitutions = (text: string): string[] => {
  const out: string[] = []
  let quote = ''
  const n = text.length
  for (let i = 0; i < n; i++) {
    const c = text[i]!
    if (quote === "'") {
      if (c === "'") quote = ''
      continue
    }
    if (c === '\\') {
      i++
      continue
    }
    if (c === "'" && quote === '') {
      quote = "'"
      continue
    }
    if (c === '"') {
      quote = quote === '"' ? '' : '"'
      continue
    }
    const isProcess = quote === '' && (c === '<' || c === '>') && text[i + 1] === '('
    if ((c === '$' && text[i + 1] === '(') || isProcess) {
      let depth = 1
      let j = i + 2
      while (j < n && depth > 0) {
        if (text[j] === '(') depth++
        else if (text[j] === ')') depth--
        j++
      }
      out.push(text.slice(i + 2, j - 1))
      i = j - 1
      continue
    }
    if (c === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > 0) {
        out.push(text.slice(i + 1, end))
        i = end
      }
    }
  }
  return out
}

const baseName = (w: string): string => w.replace(/^.*\//, '')

const WRAPPERS = new Set(['command', 'builtin', 'time', 'env', 'nice', 'nohup'])

const headIndex = (words: string[]): number => {
  let i = 0
  while (i < words.length) {
    const w = words[i]!
    if (/^[A-Za-z_]\w*=/.test(w)) i++
    else if (WRAPPERS.has(baseName(w))) {
      i++
      while (i < words.length && (/^-/.test(words[i]!) || /^[A-Za-z_]\w*=/.test(words[i]!))) i++
    } else break
  }
  return i
}

const READ_ONLY = new Set([
  'ls', 'cat', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'wc', 'pwd', 'echo', 'printf', 'which', 'whoami', 'date',
  'stat', 'file', 'du', 'df', 'tree', 'diff', 'cmp', 'sort', 'uniq', 'cut', 'tr', 'jq', 'yq', 'basename', 'dirname', 'realpath',
  'readlink', 'printenv', 'id', 'uname', 'hostname', 'ps', 'type', 'test', '[', 'true', 'false', 'sleep', 'bat',
  'cd', 'column', 'nl', 'rev', 'tac', 'seq', 'md5', 'md5sum', 'shasum', 'sha256sum', 'xxd', 'od', 'hexdump', 'lsof', 'ping',
  'whereis', 'help', 'uptime', 'free', 'nproc', 'locale', 'tty', 'expr', 'comm', 'paste', 'fold', 'strings', 'pgrep',
])

const GIT_READ = new Set([
  'status', 'log', 'diff', 'show', 'rev-parse', 'rev-list', 'ls-files', 'ls-tree', 'blame', 'describe', 'shortlog', 'cat-file',
  'grep', 'reflog', 'whatchanged', 'diff-tree', 'name-rev', 'merge-base', 'count-objects', 'for-each-ref', 'show-ref',
  'show-branch', 'check-ignore', 'diff-index', 'diff-files', 'var', 'version', 'help', 'ls-remote', 'cherry', 'range-diff',
])

const KUBECTL_READ = new Set(['get', 'describe', 'logs', 'top', 'explain', 'version', 'api-resources', 'api-versions', 'cluster-info', 'events'])

const ARG_EXEC: Record<string, RegExp> = {
  sort: /^(?:-o|--output|--compress-program)/,
  xxd: /^-[A-Za-z]*r/,
  tree: /^(?:-o|--output)/,
  rg: /^(?:--pre|--pre-glob|-z|--search-zip)/,
  ag: /^(?:-z|--search-zip)/,
  bat: /^(?:--pager)/,
  diff: /^(?:--to-file|--output)/,
}

const GIT_GLOBAL_EXEC = /^(?:-c|--config-env|--exec-path|--ext-diff|--textconv|--upload-pack|--receive-pack)/

const SED_EXEC = /(^|[;{}\s\d])[eW](\s|$|;)|\/[gpIiMm0-9]*[ew][gpIiMm0-9]*($|[;}\s])/

const gitParts = (words: string[], from: number): { sub: string; args: string[] } => {
  let i = from + 1
  while (i < words.length) {
    const w = words[i]!
    if (w === '-C' || w === '-c' || w === '--git-dir' || w === '--work-tree' || w === '--namespace') i += 2
    else if (w.startsWith('-')) i++
    else break
  }
  return { sub: words[i] ?? '', args: words.slice(i + 1) }
}

const gitReadOnly = (sub: string, args: string[]): boolean => {
  if (GIT_READ.has(sub)) return !args.some(a => a === '--output' || a.startsWith('--output=') || (sub === 'grep' && /^(?:-O|--open-files-in-pager)/.test(a)))
  const flags = args.filter(a => a.startsWith('-'))
  const plain = args.filter(a => !a.startsWith('-'))
  if (sub === 'branch') return plain.length === 0 && !flags.some(f => /^-(?:d|D|m|M|c|C|u|f)|^--(?:delete|move|copy|set-upstream|force|edit-description|unset)/.test(f))
  if (sub === 'tag') return plain.length === 0 && !flags.some(f => /^-(?:d|a|s|f|m)|^--(?:delete|force)/.test(f))
  if (sub === 'remote') return plain.length === 0 || plain[0] === 'show' || plain[0] === 'get-url'
  if (sub === 'stash') return plain[0] === 'list' || plain[0] === 'show'
  if (sub === 'config') return flags.some(f => /^--(?:get|get-all|list|get-regexp)$|^-l$/.test(f))
  if (sub === 'worktree') return plain[0] === 'list'
  return false
}

export const segmentWords = (text: string): string[] => scanSegment(text).words

const LOOP_LEAD = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!'])

const LOOP_CLOSE = new Set(['done', 'fi', 'esac', '}'])

export const stripLoopWords = (words: string[]): string[] => {
  let i = 0
  while (i < words.length && LOOP_LEAD.has(words[i]!)) i++
  return words.slice(i)
}

export const isLoopHeader = (words: string[]): boolean => {
  const w = stripLoopWords(words)
  return w[0] === 'for' || w[0] === 'select' || (w.length === 0 && words.length > 0)
}

const loopCloseOk = (w: string[]): boolean =>
  w.length === 1 || (w.length === 3 && w[1] === '<' && /^[\w./~-]+$/.test(w[2]!))

const ghApiReadOnly = (args: string[]): boolean => {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (!a.startsWith('-')) continue
    if (a === '--paginate' || a === '--slurp' || a === '-i' || a === '--include' || a === '--silent') continue
    if (a === '--jq' || a === '-q' || a === '--hostname' || a === '--cache') {
      i++
      continue
    }
    if (/^--(?:jq|hostname|cache)=/.test(a)) continue
    if (a === '-H' || a === '--header') {
      if (!/^Accept:/i.test(args[i + 1] ?? '')) return false
      i++
      continue
    }
    if (/^--header=Accept:/i.test(a)) continue
    if (a === '-X' || a === '--method') {
      if (args[i + 1] !== 'GET') return false
      i++
      continue
    }
    if (a === '-XGET' || a === '--method=GET') continue
    return false
  }
  return true
}

const ghReadOnly = (args: string[]): boolean => {
  const pos: string[] = []
  let areaAt = -1
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '-R' || a === '--repo' || a === '--hostname') i++
    else if (!a.startsWith('-')) {
      if (areaAt < 0) areaAt = i
      pos.push(a)
    }
  }
  const [area, action] = pos
  if (area === 'search') return true
  if (area === 'api') return ghApiReadOnly(args.slice(areaAt + 1))
  if (area === 'pr' || area === 'issue' || area === 'run' || area === 'release' || area === 'repo') {
    return action !== undefined && ['view', 'list', 'status', 'diff', 'checks'].includes(action)
  }
  return false
}

const PURE_READ = new Set(['cat', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'ls', 'wc', 'echo', 'printf', 'stat', 'file', 'du', 'basename', 'dirname', 'pwd', 'realpath', 'readlink'])

const dollarOutsideSingle = (text: string): boolean => {
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote === "'") {
      if (c === "'") quote = ''
    } else if (c === '\\') {
      if (text[i + 1] === '$') return true
      i++
    } else if (c === '$') return true
    else if (quote === '"') {
      if (c === '"') quote = ''
    } else if (c === "'" || c === '"') quote = c
  }
  return false
}

const VAR_REF = /\$[A-Za-z_{0-9@*#?!-]/

const forHeaderOk = (words: string[]): boolean => {
  const w = stripLoopWords(words)
  if (w[0] !== 'for' && w[0] !== 'select') return true
  const at = w.indexOf('in')
  return at < 0 || !w.slice(at + 1).some(x => x.startsWith('-'))
}

const segmentReadOnly = (seg: ShellSegment): boolean => {
  const scan = scanSegment(seg.text)
  if (scan.writes) return false
  for (const inner of substitutions(seg.text)) if (!isReadOnlyCommand(inner)) return false
  const lead = stripLoopWords(scan.words)
  if (isLoopHeader(scan.words)) return forHeaderOk(scan.words)
  if (lead.length > 0 && LOOP_CLOSE.has(lead[0]!)) return loopCloseOk(lead)
  if (lead.length !== scan.words.length) {
    const rest = seg.text.replace(/^\s*(?:(?:do|then|else|elif|if|while|until|!)\s+)+/, '')
    return rest !== seg.text && segmentReadOnly({ ...seg, text: rest })
  }
  const hi = headIndex(scan.words)
  if (scan.words.slice(0, hi).some(w => /^[A-Za-z_]\w*=/.test(w))) return false
  const head = scan.words[hi]
  if (head === undefined) return scan.words.length > 0 && !scan.writes
  const name = baseName(head)
  const args = scan.words.slice(hi + 1)
  if (name === 'jq' || name === 'yq' || name === 'awk' || name === 'gawk') {
    if (dollarOutsideSingle(seg.text)) return false
  } else if (!PURE_READ.has(name) && args.some(a => VAR_REF.test(a))) return false
  if (name === 'xxd' && args.filter(a => !a.startsWith('-')).length > 1) return false
  if (READ_ONLY.has(name)) {
    const exec = ARG_EXEC[name]
    return !exec || !args.some(a => exec.test(a))
  }
  if (name === 'awk' || name === 'gawk') return !args.some(a => /^-[A-Za-z]*f|^--file|^-[A-Za-z]*i|^--include/.test(a) || /system\s*\(|>|\|/.test(a))
  if (name === 'sed') {
    if (args.some(a => /^-[A-Za-z]*[if]|^--in-place|^--file/.test(a))) return false
    const scripts = args.map(a => a.replace(/^(?:-e|--expression=?)/, '')).filter(a => a !== '' && !/^-/.test(a))
    return !scripts.some(a => /(^|[;{}\s])w\s+\S/.test(a) || SED_EXEC.test(a))
  }
  if (name === 'find') return !args.some(a => /^-(?:delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/.test(a))
  if (name === 'fd' || name === 'fdfind') return !args.some(a => /^(?:-x|-X|--exec|--exec-batch)$/.test(a))
  if (name === 'git') {
    if (scan.words.slice(hi + 1).some(w => GIT_GLOBAL_EXEC.test(w))) return false
    const { sub, args: gargs } = gitParts(scan.words, hi)
    return gitReadOnly(sub, gargs)
  }
  if (name === 'gh') return ghReadOnly(args)
  if (name === 'kubectl') {
    const sub = args.find(a => !a.startsWith('-') && !/^(?:prod|production)/.test(a))
    return sub !== undefined && KUBECTL_READ.has(sub)
  }
  if (name === 'docker') return ['ps', 'images', 'logs', 'inspect', 'stats', 'top', 'version', 'info'].includes(args[0] ?? '')
  if (name === 'npm' || name === 'pnpm' || name === 'yarn' || name === 'bun') return ['ls', 'list', 'view', 'outdated', 'why'].includes(args[0] ?? '')
  return false
}

export const isReadOnlyCommand = (command: string): boolean => {
  const segs = splitSegments(command)
  if (segs.length === 0) return false
  if (segs.some(s => s.bg)) return false
  return segs.every(segmentReadOnly)
}

const INTERPRETERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'])
const SQL_CLIENTS = new Set(['psql', 'mysql', 'mariadb', 'sqlite3', 'mongosh', 'mongo', 'sqlcmd', 'clickhouse-client', 'duckdb', 'usql', 'pgcli', 'mycli', 'snowsql', 'bq', 'cockroach'])
const TEXT_ONLY = new Set(['echo', 'printf', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'cat', 'head', 'tail', 'less', 'more', 'man', 'which', 'whereis', 'type', 'wc', 'tr', 'cut', 'sort', 'uniq', 'diff', 'ls', 'touch', 'mkdir', 'cp', 'mv', 'ln', 'tee', 'sed', 'awk', 'open', 'code', 'cd', 'export', 'alias', 'read'])

const BROAD_PATH = /^(?:\/|~\/?|\$\{?HOME\}?\/?|\*|\.\/?|\.\.\/?|\/\*|~\/\*|\$\{?HOME\}?\/\*|\.\/\*|\.\.\/\*|\/(?:usr|etc|var|bin|sbin|lib|lib64|opt|home|root|boot|dev|proc|sys|mnt|srv|Users|System|Library|Applications|Volumes)\/?\*?)$/

const KUBE_MUTATING = new Set(['apply', 'delete', 'patch', 'scale', 'rollout', 'edit', 'replace', 'drain', 'cordon', 'uncordon', 'taint', 'exec', 'create', 'set', 'annotate', 'label', 'run', 'cp'])

const hasShortFlag = (flags: string[], letters: string): boolean => flags.some(f => /^-[A-Za-z]+$/.test(f) && [...letters].some(l => f.includes(l)))

const wordDangers = (words: string[], i: number, rawSegment: string, out: Danger[]): void => {
  const name = baseName(words[i]!)
  const rest = words.slice(i + 1)
  const flags = rest.filter(w => w.startsWith('-'))
  const operands = rest.filter(w => !w.startsWith('-'))
  if (name === 'rm') {
    const recursive = hasShortFlag(flags, 'rR') || flags.includes('--recursive')
    const force = hasShortFlag(flags, 'f') || flags.includes('--force')
    const broad = operands.some(o => BROAD_PATH.test(o) || /^\/[^/]+\/?$/.test(o))
    if (recursive && broad) out.push({ level: 'high', reason: `rm recursive delete on broad path (${operands.filter(o => BROAD_PATH.test(o) || /^\/[^/]+\/?$/.test(o)).join(' ')})` })
    else if (recursive && force) out.push({ level: 'medium', reason: 'rm -rf recursive force delete' })
    return
  }
  if (name === 'git') {
    const { sub, args } = gitParts(words, i)
    const aflags = args.filter(a => a.startsWith('-'))
    if (sub === 'push') {
      const lease = aflags.some(a => a.startsWith('--force-with-lease'))
      const force = aflags.includes('--force') || aflags.includes('-f') || args.some(a => /^\+\S/.test(a)) || aflags.some(a => /^-[A-Za-z]*f[A-Za-z]*$/.test(a))
      if (force) out.push({ level: 'high', reason: 'git push --force overwrites remote history' })
      else if (lease) out.push({ level: 'medium', reason: 'git push --force-with-lease rewrites remote history' })
    } else if (sub === 'reset' && aflags.includes('--hard')) out.push({ level: 'high', reason: 'git reset --hard discards uncommitted work' })
    else if (sub === 'clean' && (aflags.some(a => /^-[A-Za-z]*f/.test(a)) || aflags.includes('--force')) && !aflags.some(a => a === '-n' || a === '--dry-run')) out.push({ level: 'high', reason: 'git clean -f deletes untracked files' })
    return
  }
  if (name === 'kubectl') {
    const verb = rest.find(w => !w.startsWith('-') && !/^(?:prod|production)/.test(w))
    const joined = rest.join(' ')
    const prod = /(?:--context[= ]|--kubeconfig[= ]|use-context\s+|--namespace[= ]|-n\s+)\S*prod/i.test(joined) || words.slice(0, i).some(w => /^KUBECONFIG=.*prod/i.test(w))
    if (verb === 'delete') out.push({ level: 'high', reason: prod ? 'kubectl delete against a production context' : 'kubectl delete removes cluster resources' })
    else if (prod) out.push({ level: verb !== undefined && KUBE_MUTATING.has(verb) ? 'high' : 'medium', reason: 'kubectl targeting a production context' })
    return
  }
  if (name === 'terraform' || name === 'terragrunt' || name === 'tofu') {
    if (operands[0] === 'destroy' || (operands[0] === 'apply' && flags.includes('-destroy'))) out.push({ level: 'high', reason: `${name} destroy tears down infrastructure` })
    return
  }
  if (name === 'chmod') {
    if (hasShortFlag(flags, 'R') && operands.some(o => /^0?777$|^a\+rwx$/.test(o))) out.push({ level: 'high', reason: 'chmod -R 777 makes files world-writable' })
    return
  }
  if (name === 'dd') {
    const of = rest.find(w => w.startsWith('of='))
    if (of) out.push({ level: /^of=\/dev\//.test(of) ? 'high' : 'medium', reason: `dd ${of} overwrites its target` })
    return
  }
  if (/^mkfs(?:\.\w+)?$/.test(name)) {
    out.push({ level: 'high', reason: 'mkfs formats a filesystem' })
    return
  }
  if ((name === 'npm' || name === 'pnpm' || name === 'yarn' || name === 'bun') && operands[0] === 'publish' && !flags.includes('--dry-run')) {
    out.push({ level: 'medium', reason: `${name} publish releases a public package` })
  }
  void rawSegment
}

const dangerSegments = (command: string, depth: number): Danger[] => {
  const out: Danger[] = []
  if (depth > 4) return out
  const segs = splitSegments(command)
  segs.forEach((seg, idx) => {
    const scan = scanSegment(seg.text)
    const hi = headIndex(scan.words)
    const head = scan.words[hi]
    const name = head === undefined ? '' : baseName(head)
    for (const inner of substitutions(seg.text)) out.push(...dangerSegments(inner, depth + 1))
    if (head === undefined) return
    if (INTERPRETERS.has(name)) {
      const cIdx = scan.words.findIndex((w, k) => k > hi && /^-[A-Za-z]*c$/.test(w))
      if (cIdx >= 0 && scan.words[cIdx + 1] !== undefined) out.push(...dangerSegments(scan.words[cIdx + 1]!, depth + 1))
      if (seg.body) out.push(...dangerSegments(seg.body, depth + 1))
    } else if (name === 'eval') {
      out.push(...dangerSegments(scan.words.slice(hi + 1).join(' '), depth + 1))
    } else if (name === 'ssh' || name === 'su' || ((name === 'docker' || name === 'kubectl') && scan.words.includes('exec'))) {
      scan.words.slice(hi + 1).filter(w => /\s/.test(w)).forEach(w => out.push(...dangerSegments(w, depth + 1)))
    }
    if (TEXT_ONLY.has(name)) return
    for (let i = hi; i < scan.words.length; i++) wordDangers(scan.words, i, seg.text, out)
    if (scan.words.slice(hi).some(w => SQL_CLIENTS.has(baseName(w)))) {
      const sql = seg.text + '\n' + (seg.body ?? '')
      if (/\bDROP\s+(?:TABLE|DATABASE|SCHEMA)\b/i.test(sql)) out.push({ level: 'high', reason: 'SQL DROP removes data permanently' })
      if (/\bTRUNCATE\b/i.test(sql)) out.push({ level: 'high', reason: 'SQL TRUNCATE empties a table' })
      if (/\bDELETE\s+FROM\s+[\w."`]+\s*(?:;|["'`]|$)/i.test(sql)) out.push({ level: 'medium', reason: 'SQL DELETE without WHERE clause' })
    }
    if ((name === 'curl' || name === 'wget')) {
      const next = segs[idx + 1]
      if (next && (next.op === '|' || next.op === '|&')) {
        const nw = scanSegment(next.text).words
        const nh = nw[headIndex(nw)] ?? ''
        const target = baseName(nh === 'sudo' ? (nw[headIndex(nw) + 1] ?? '') : nh)
        if (INTERPRETERS.has(target) || target === 'python' || target === 'python3' || target === 'node' || target === 'perl' || target === 'ruby') {
          out.push({ level: 'high', reason: `piping ${name} output straight into ${target}` })
        }
      }
    }
    if (INTERPRETERS.has(name) && scan.words.some((w, k) => k > hi && /^\$\(\s*(?:curl|wget)\b/.test(w))) {
      out.push({ level: 'high', reason: `running downloaded script via ${name}` })
    }
    if (INTERPRETERS.has(name) && /<\(\s*(?:curl|wget)\b/.test(seg.text)) out.push({ level: 'high', reason: `running downloaded script via ${name} <(…)` })
  })
  return out
}

const maskQuoted = (command: string): string => {
  let out = ''
  let quote = ''
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!
    if (quote) {
      if (c === quote) {
        quote = ''
        out += c
      } else out += ' '
    } else {
      if (c === "'" || c === '"') quote = c
      out += c
    }
  }
  return out
}

export const dangerOf = (command: string): Danger[] => {
  const found: Danger[] = []
  if (/:\s*\(\s*\)\s*\{/.test(maskQuoted(command)) && !/^\s*(?:echo|printf)\b/.test(command)) found.push({ level: 'high', reason: 'fork bomb pattern' })
  found.push(...dangerSegments(command, 0))
  const seen = new Set<string>()
  const unique = found.filter(d => {
    const key = `${d.level}|${d.reason}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return unique.sort((a, b) => (a.level === b.level ? 0 : a.level === 'high' ? -1 : 1))
}
