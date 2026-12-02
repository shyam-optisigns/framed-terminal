import type { DiagramResult } from '../contracts'
import { type Row, bodyLines, clip, fail, finish, series, strWidth, summarizeList } from './text'

type Node = { text: string; indent: number; kids: Node[] }

const SHAPE = /^[\w-]*(?:\(\(|\)\)|\{\{|\(|\[|\{|\))(.*?)(?:\)\)|\(\(|\}\}|\)|\]|\}|)$/

const clean = (raw: string): string => {
  const t = raw.trim()
  const m = SHAPE.exec(t)
  const inner = m && /[()[\]{}]/.test(t) ? m[1]! : t
  return inner.replace(/<br\s*\/?>/gi, ' ').replace(/^["`]+|["`]+$/g, '').trim()
}

export const drawMindmap = (source: string, columns: number): DiagramResult => {
  const lines = bodyLines(source, /^mindmap\b/i).slice(1).filter(l => !/^\s*(::|:::|%%)/.test(l))
  if (lines.length === 0) return fail('mindmap', 'empty mindmap')
  const roots: Node[] = []
  const stack: Node[] = []
  for (const line of lines) {
    const indent = line.replace(/\t/g, '    ').search(/\S/)
    const node: Node = { text: clean(line), indent, kids: [] }
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop()
    const parent = stack[stack.length - 1]
    if (parent) parent.kids.push(node)
    else roots.push(node)
    stack.push(node)
  }
  const root = roots[0]!
  root.kids.push(...roots.slice(1))
  const rows: Row[] = [[[clip(root.text, columns), 'accent']]]
  let depthNeeded = 0
  const walk = (node: Node, prefix: string, branch: number, depth: number) => {
    node.kids.forEach((kid, i) => {
      const last = i === node.kids.length - 1
      const hue = depth === 0 ? i : branch
      const lead = prefix + (last ? '└─ ' : '├─ ')
      depthNeeded = Math.max(depthNeeded, strWidth(lead) + 4)
      rows.push([[lead, 'muted'], [clip(kid.text, Math.max(1, columns - strWidth(lead))), series(hue)]])
      walk(kid, prefix + (last ? '   ' : '│  '), hue, depth + 1)
    })
  }
  walk(root, '', 0, 0)
  if (depthNeeded > columns) return fail('mindmap', `too deep: needs ${depthNeeded} cols, have ${columns}`)
  const branches = root.kids.map(k => k.text)
  return finish('mindmap', rows, `mindmap: root "${root.text}" with ${branches.length} branches: ${summarizeList(branches)}`, columns)
}
