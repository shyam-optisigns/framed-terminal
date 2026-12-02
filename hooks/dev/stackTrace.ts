import { toLines } from './ansi'

export type StackFrame = { fn?: string; file: string; line?: number; col?: number; isLibrary: boolean }

const num = (s: string | undefined): number | undefined => (s === undefined ? undefined : parseInt(s, 10))

const nodeLibrary = (file: string): boolean =>
  /node_modules/.test(file) || /^node:/.test(file) || /(^|\/)internal\//.test(file) || !/[\/\\]/.test(file)

const pythonLibrary = (file: string): boolean =>
  /site-packages|dist-packages|\/lib\/python[\d.]*\/|^<frozen|\/\.pyenv\/versions\/[^/]+\/lib\//.test(file)

const goLibrary = (file: string): boolean =>
  /\/pkg\/mod\/|GOROOT|\/usr\/local\/go\/|\/usr\/lib\/go|\/go\/src\/(?:runtime|internal|net|os|sync|testing|fmt|reflect)\/|^runtime\/|\/runtime\/(?:panic|proc|asm)/.test(file)

const javaLibrary = (fn: string): boolean =>
  /^(?:java|javax|jdk|sun|kotlin|kotlinx|scala|org\.junit|org\.springframework|org\.apache|com\.sun|io\.netty|reactor)\./.test(fn)

const rustLibrary = (file: string): boolean =>
  /^\/rustc\/|\.cargo\/registry|\.cargo\/git|\/library\/(?:std|core|alloc)\//.test(file)

const cleanFile = (file: string): string => file.replace(/^file:\/\//, '')

const parseNode = (lines: string[]): StackFrame[] => {
  const frames: StackFrame[] = []
  for (const l of lines) {
    const m = l.match(/^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+)(?::(\d+))?\)?\s*$/)
    if (!m) continue
    const file = cleanFile(m[2]!)
    if (/^\s*at\s+\S+\.java/.test(l)) continue
    frames.push({ fn: m[1], file, line: num(m[3]), col: num(m[4]), isLibrary: nodeLibrary(file) })
  }
  return frames
}

const parsePython = (lines: string[]): StackFrame[] => {
  const frames: StackFrame[] = []
  for (const l of lines) {
    const m = l.match(/^\s*File "(.+?)", line (\d+)(?:, in (.+))?$/)
    if (m) frames.push({ fn: m[3], file: m[1]!, line: num(m[2]), isLibrary: pythonLibrary(m[1]!) })
  }
  return frames
}

const parseGo = (lines: string[]): StackFrame[] => {
  const frames: StackFrame[] = []
  for (let i = 0; i < lines.length - 1; i++) {
    const loc = lines[i + 1]!.match(/^\t(\S.*?):(\d+)(?: \+0x[0-9a-f]+)?$/)
    if (!loc || /^\t/.test(lines[i]!) || lines[i]!.trim() === '') continue
    const fn = lines[i]!.trim().replace(/\(.*\)$/, '').replace(/\(0x[^)]*\)$/, '')
    frames.push({ fn, file: loc[1]!, line: num(loc[2]), isLibrary: goLibrary(loc[1]!) || /^(?:runtime|testing|internal)\b/.test(fn) })
    i++
  }
  return frames
}

const parseJava = (lines: string[]): StackFrame[] => {
  const frames: StackFrame[] = []
  for (const l of lines) {
    const m = l.match(/^\s*at\s+([\w.$<>]+(?:\/[\w.$<>]+)*)\(([^():]+)(?::(\d+))?\)\s*$/) ?? l.match(/^\s*at\s+([\w.$<>/]+)\((Native Method|Unknown Source)\)\s*$/)
    if (!m) continue
    const fn = m[1]!.replace(/^[\w.]+\//, '')
    frames.push({ fn, file: m[2]!, line: num(m[3]), isLibrary: javaLibrary(fn) || /Native Method|Unknown Source/.test(m[2]!) })
  }
  return frames
}

const parseRust = (lines: string[]): StackFrame[] => {
  const frames: StackFrame[] = []
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i]!.match(/^\s*(\d+):\s+(?:0x[0-9a-f]+\s+-\s+)?(.+?)\s*$/)
    if (!h) continue
    const at = lines[i + 1]?.match(/^\s+at\s+(.+?):(\d+)(?::(\d+))?\s*$/)
    if (at) {
      frames.push({ fn: h[2], file: at[1]!, line: num(at[2]), col: num(at[3]), isLibrary: rustLibrary(at[1]!) || /^(?:std|core|alloc)::|^__rust|^_?rust_/.test(h[2]!) })
      i++
    }
  }
  return frames
}

export const parseStackTrace = (text: string): StackFrame[] | null => {
  const lines = toLines(text)
  const joined = lines.join('\n')
  let frames: StackFrame[] = []
  if (/Traceback \(most recent call last\)|^\s*File ".+", line \d+/m.test(joined)) frames = parsePython(lines)
  else if (/^\s*\d+:\s+.+\n\s+at\s+.+:\d+/m.test(joined) && /panicked|stack backtrace|rust/i.test(joined)) frames = parseRust(lines)
  else if (/^\t\S.*:\d+(?: \+0x[0-9a-f]+)?$/m.test(joined) && /goroutine|panic:|\.go:\d+/.test(joined)) frames = parseGo(lines)
  else if (/^\s*at\s+[\w.$<>/]+\([^():]*(?::\d+)?\)\s*$/m.test(joined) && /\.(?:java|kt|scala)\b|Native Method|Unknown Source/.test(joined)) frames = parseJava(lines)
  else frames = parseNode(lines)
  return frames.length > 0 ? frames : null
}

export const errorHeadline = (text: string): string | null => {
  const lines = toLines(text).map(l => l.replace(/\s+$/, ''))
  const tb = lines.findIndex(l => /^Traceback \(most recent call last\)/.test(l))
  if (tb >= 0) {
    let best: string | null = null
    for (let i = tb + 1; i < lines.length; i++) {
      const l = lines[i]!
      if (/^[A-Za-z_][\w.]*(?:Error|Exception|Exit|Interrupt|Warning)\b(?::.*)?$/.test(l) || /^[A-Za-z_][\w.]*: .+$/.test(l) && !/^(?:During|The above)/.test(l) && !/^\s/.test(l) && i > tb + 1 && !/^File /.test(l)) best = l.trim()
    }
    if (best) return best
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!.trim()
    const pm = l.match(/^thread '.*' panicked at (.+?):?$/)
    if (pm) {
      const next = lines[i + 1]?.trim()
      return next && !/^note:|^stack backtrace/.test(next) ? `panicked at ${pm[1]}: ${next}` : `panicked at ${pm[1]}`
    }
    const pm2 = l.match(/^thread '.*' panicked at (.+)$/)
    if (pm2) return `panicked at ${pm2[1]}`
  }
  const go = lines.find(l => /^panic: /.test(l))
  if (go) return go.trim()
  const java = lines.find(l => /^(?:Exception in thread "[^"]+"\s+)?(?:Caused by:\s+)?[\w.$]+(?:Exception|Error)(?::.*)?$/.test(l.trim()) && /\./.test(l.trim().split(':')[0]!))
  if (java) return java.trim().replace(/^Exception in thread "[^"]+"\s+/, '')
  const node = lines.find(l => /^(?:Uncaught\s+)?(?:[A-Z]\w*)?(?:Error|Exception)(?::\s.*)?$/.test(l.trim()))
  if (node) return node.trim().replace(/^Uncaught\s+/, '')
  const generic = lines.find(l => /^\w*Error: /.test(l.trim()))
  return generic ? generic.trim() : null
}
