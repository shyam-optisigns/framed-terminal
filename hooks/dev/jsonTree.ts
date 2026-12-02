export type JsonTreeOptions = { maxDepth: number; maxItems: number; columns: number }

export type JsonTreeLine = { text: string; depth: number; collapsedKey?: string }

const isContainer = (v: unknown): v is Record<string, unknown> | unknown[] => typeof v === 'object' && v !== null

const fit = (text: string, columns: number): string => (text.length > columns ? text.slice(0, Math.max(1, columns - 1)) + '…' : text)

const primitive = (value: unknown, room: number): string => {
  if (value === null) return 'null'
  if (typeof value === 'string') {
    const quoted = JSON.stringify(value)
    const max = Math.max(8, room)
    return quoted.length > max ? quoted.slice(0, max - 2) + '…"' : quoted
  }
  if (value === undefined) return 'undefined'
  return String(value)
}

const entriesOf = (v: Record<string, unknown> | unknown[]): [string, unknown][] =>
  Array.isArray(v) ? v.map((x, i) => [`[${i}]`, x] as [string, unknown]) : Object.entries(v)

const summary = (v: Record<string, unknown> | unknown[]): string => (Array.isArray(v) ? `[${v.length}]` : `{${Object.keys(v).length}}`)

export const jsonTree = (value: unknown, opts: JsonTreeOptions): JsonTreeLine[] => {
  const lines: JsonTreeLine[] = []
  if (!isContainer(value)) {
    lines.push({ text: fit(primitive(value, opts.columns - 4), opts.columns), depth: 0 })
    return lines
  }
  const walk = (node: Record<string, unknown> | unknown[], prefix: string, depth: number, path: string): void => {
    const all = entriesOf(node)
    const shown = all.slice(0, Math.max(0, opts.maxItems))
    const hidden = all.length - shown.length
    shown.forEach(([key, child], idx) => {
      const last = idx === shown.length - 1 && hidden === 0
      const guide = last ? '└─ ' : '├─ '
      const childPath = Array.isArray(node) ? `${path}${key}` : path === '' ? key : `${path}.${key}`
      if (isContainer(child)) {
        const collapsed = depth + 1 >= opts.maxDepth && entriesOf(child).length > 0
        lines.push({
          text: fit(`${prefix}${guide}${key} ${summary(child)}${collapsed ? ' …' : ''}`, opts.columns),
          depth,
          collapsedKey: collapsed ? childPath : undefined,
        })
        if (!collapsed) walk(child, prefix + (last ? '   ' : '│  '), depth + 1, childPath)
      } else {
        const head = `${prefix}${guide}${key}: `
        lines.push({ text: fit(head + primitive(child, opts.columns - head.length), opts.columns), depth })
      }
    })
    if (hidden > 0) lines.push({ text: fit(`${prefix}└─ … ${hidden} more`, opts.columns), depth, collapsedKey: path === '' ? '*' : path })
  }
  walk(value, '', 0, '')
  return lines
}
