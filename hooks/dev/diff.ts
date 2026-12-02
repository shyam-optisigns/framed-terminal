export type DiffOpts = { context?: number; startLine?: number }

type Op = { t: ' ' | '+' | '-'; s: string }

const LCS_LIMIT = 2000

const toLines = (text: string): string[] => {
  if (text === '') return []
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

const diffOps = (a: string[], b: string[]): Op[] => {
  let lo = 0
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) lo++
  let ea = a.length
  let eb = b.length
  while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) {
    ea--
    eb--
  }
  const out: Op[] = []
  for (let i = 0; i < lo; i++) out.push({ t: ' ', s: a[i]! })
  const n = ea - lo
  const m = eb - lo
  if (n > LCS_LIMIT || m > LCS_LIMIT) {
    for (let i = lo; i < ea; i++) out.push({ t: '-', s: a[i]! })
    for (let j = lo; j < eb; j++) out.push({ t: '+', s: b[j]! })
  } else if (n === 0 || m === 0) {
    for (let i = lo; i < ea; i++) out.push({ t: '-', s: a[i]! })
    for (let j = lo; j < eb; j++) out.push({ t: '+', s: b[j]! })
  } else {
    const w = m + 1
    const table = new Int32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i * w + j] =
          a[lo + i] === b[lo + j] ? table[(i + 1) * w + j + 1]! + 1 : Math.max(table[(i + 1) * w + j]!, table[i * w + j + 1]!)
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (a[lo + i] === b[lo + j]) {
        out.push({ t: ' ', s: a[lo + i]! })
        i++
        j++
      } else if (table[(i + 1) * w + j]! >= table[i * w + j + 1]!) {
        out.push({ t: '-', s: a[lo + i]! })
        i++
      } else {
        out.push({ t: '+', s: b[lo + j]! })
        j++
      }
    }
    while (i < n) out.push({ t: '-', s: a[lo + i++]! })
    while (j < m) out.push({ t: '+', s: b[lo + j++]! })
  }
  for (let i = ea; i < a.length; i++) out.push({ t: ' ', s: a[i]! })
  return out
}

export const unifiedDiff = (oldText: string, newText: string, opts: DiffOpts = {}): string => {
  if (oldText === newText) return ''
  const context = Math.max(0, Math.floor(opts.context ?? 3))
  const base = Math.max(1, Math.floor(opts.startLine ?? 1)) - 1
  const ops = diffOps(toLines(oldText), toLines(newText))
  const changed: number[] = []
  ops.forEach((op, i) => {
    if (op.t !== ' ') changed.push(i)
  })
  if (changed.length === 0) return ''
  const ranges: [number, number][] = []
  for (const idx of changed) {
    const from = Math.max(0, idx - context)
    const to = Math.min(ops.length - 1, idx + context)
    const last = ranges[ranges.length - 1]
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to)
    else ranges.push([from, to])
  }
  const oldBefore: number[] = []
  const newBefore: number[] = []
  let oc = 0
  let nc = 0
  for (const op of ops) {
    oldBefore.push(oc)
    newBefore.push(nc)
    if (op.t !== '+') oc++
    if (op.t !== '-') nc++
  }
  const out: string[] = []
  for (const [from, to] of ranges) {
    const slice = ops.slice(from, to + 1)
    const oldLen = slice.filter(o => o.t !== '+').length
    const newLen = slice.filter(o => o.t !== '-').length
    const oldStart = base + oldBefore[from]! + (oldLen === 0 ? 0 : 1)
    const newStart = base + newBefore[from]! + (newLen === 0 ? 0 : 1)
    out.push(`@@ -${oldStart},${oldLen} +${newStart},${newLen} @@`)
    for (const op of slice) out.push(op.t + op.s)
  }
  return out.join('\n')
}

export const diffStats = (oldText: string, newText: string): { added: number; removed: number } => {
  if (oldText === newText) return { added: 0, removed: 0 }
  let added = 0
  let removed = 0
  for (const op of diffOps(toLines(oldText), toLines(newText))) {
    if (op.t === '+') added++
    else if (op.t === '-') removed++
  }
  return { added, removed }
}

export type WordSeg = { text: string; changed: boolean }

const tokenize = (s: string): string[] => s.match(/\s+|[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g) ?? []

const merge = (segs: WordSeg[]): WordSeg[] => {
  const out: WordSeg[] = []
  for (const s of segs) {
    const last = out[out.length - 1]
    if (last && last.changed === s.changed) last.text += s.text
    else out.push({ text: s.text, changed: s.changed })
  }
  return out
}

export const wordDiff = (oldLine: string, newLine: string): { old: WordSeg[]; new: WordSeg[] } => {
  const ops = diffOps(tokenize(oldLine), tokenize(newLine))
  const o: WordSeg[] = []
  const n: WordSeg[] = []
  for (const op of ops) {
    if (op.t === ' ') {
      o.push({ text: op.s, changed: false })
      n.push({ text: op.s, changed: false })
    } else if (op.t === '-') o.push({ text: op.s, changed: true })
    else n.push({ text: op.s, changed: true })
  }
  return { old: merge(o), new: merge(n) }
}
