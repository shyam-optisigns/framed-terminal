export type TurnChange = { file: string; added: number; removed: number; hunks: string[]; shell: boolean }

const HUNK_LINES = 6

const lineCount = (s: unknown): number => (typeof s === 'string' && s.length > 0 ? s.replace(/\n$/, '').split('\n').length : 0)

const previewLines = (oldText: unknown, newText: unknown): string[] => {
  const out: string[] = []
  if (typeof oldText === 'string' && oldText) for (const l of oldText.replace(/\n$/, '').split('\n')) out.push(`-${l}`)
  if (typeof newText === 'string' && newText) for (const l of newText.replace(/\n$/, '').split('\n')) out.push(`+${l}`)
  return out.slice(0, HUNK_LINES)
}

export const mergeChange = (list: readonly TurnChange[], change: TurnChange): TurnChange[] => {
  const at = list.findIndex(c => c.file === change.file)
  if (at < 0) return [...list, change]
  const prev = list[at]!
  const merged: TurnChange = {
    file: prev.file,
    added: prev.added + change.added,
    removed: prev.removed + change.removed,
    hunks: [...prev.hunks, ...change.hunks].slice(0, HUNK_LINES),
    shell: prev.shell && change.shell,
  }
  return list.map((c, i) => (i === at ? merged : c))
}

const tokenize = (segment: string): string[] => {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(segment))) out.push(m[1] ?? m[2] ?? m[3] ?? '')
  return out
}

const isPathLike = (t: string): boolean => t.length > 0 && !t.startsWith('-') && !t.startsWith('$') && !t.startsWith('&') && t !== '/dev/null' && !/^[|<>;]/.test(t)

export const shellTouched = (command: string): string[] => {
  const files: string[] = []
  const add = (f: string): void => {
    if (isPathLike(f) && !files.includes(f)) files.push(f)
  }
  for (const raw of command.split(/&&|\|\||;|\n/)) {
    const seg = raw.trim()
    if (!seg) continue
    for (const m of seg.matchAll(/(?:^|[^<>0-9&])(?:\d?>>?|&>)\s*("[^"]+"|'[^']+'|[^\s|;&<>]+)/g)) add(m[1]!.replace(/^["']|["']$/g, ''))
    const pipeParts = seg.split('|')
    for (const part of pipeParts) {
      const words = tokenize(part.replace(/\d?>>?\s*\S+/g, ' '))
      const cmd = words[0] === 'sudo' ? words.slice(1) : words
      const head = cmd[0]
      const rest = cmd.slice(1)
      if (head === 'rm') rest.forEach(add)
      else if (head === 'mv') rest.forEach(add)
      else if (head === 'tee') rest.forEach(add)
      else if (head === 'git' && rest[0] === 'checkout' && rest.includes('--')) rest.slice(rest.indexOf('--') + 1).forEach(add)
      else if (head === 'git' && rest[0] === 'restore') rest.slice(1).forEach(add)
      else if (head === 'sed' && rest.some(a => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) {
        const args = rest.filter(a => a !== '' && !a.startsWith('-'))
        args.slice(1).forEach(add)
      }
    }
  }
  return files
}

export const changesFromTool = (name: string, input: unknown): TurnChange[] => {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  if (name === 'Edit' && typeof i.file_path === 'string') {
    return [{ file: i.file_path, added: lineCount(i.new_string), removed: lineCount(i.old_string), hunks: previewLines(i.old_string, i.new_string), shell: false }]
  }
  if (name === 'MultiEdit' && typeof i.file_path === 'string' && Array.isArray(i.edits)) {
    let list: TurnChange[] = []
    for (const e of i.edits as Record<string, unknown>[]) {
      list = mergeChange(list, { file: i.file_path, added: lineCount(e.new_string), removed: lineCount(e.old_string), hunks: previewLines(e.old_string, e.new_string), shell: false })
    }
    return list
  }
  if (name === 'Write' && typeof i.file_path === 'string') {
    return [{ file: i.file_path, added: lineCount(i.content), removed: 0, hunks: previewLines('', i.content), shell: false }]
  }
  if (name === 'NotebookEdit' && typeof i.notebook_path === 'string') {
    return [{ file: i.notebook_path, added: lineCount(i.new_source), removed: 0, hunks: previewLines('', i.new_source), shell: false }]
  }
  if (name === 'Bash' && typeof i.command === 'string') {
    return shellTouched(i.command).map(file => ({ file, added: 0, removed: 0, hunks: [], shell: true }))
  }
  return []
}

export const accumulateChanges = (list: readonly TurnChange[], name: string, input: unknown): TurnChange[] =>
  changesFromTool(name, input).reduce<TurnChange[]>((acc, c) => mergeChange(acc, c), [...list])

export const changeTotals = (list: readonly TurnChange[]): { files: number; added: number; removed: number } => ({
  files: list.length,
  added: list.reduce((s, c) => s + c.added, 0),
  removed: list.reduce((s, c) => s + c.removed, 0),
})
