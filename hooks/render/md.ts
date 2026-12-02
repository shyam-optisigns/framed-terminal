import type { AlertKind, Block, Inline, ListItem } from '../contracts'
import { inlineMarkdown } from './inline'

const ALERT_TAG: Record<AlertKind, string> = {
  note: 'NOTE',
  tip: 'TIP',
  important: 'IMPORTANT',
  warning: 'WARNING',
  caution: 'CAUTION',
}

export const tableMarkdown = (node: Extract<Block, { type: 'table' }>): string => {
  const cell = (c: readonly Inline[]): string => inlineMarkdown(c).replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const n = Math.max(node.header.length, 1)
  const sep = Array.from({ length: n }, (_, i) => {
    const a = node.align[i] ?? null
    return a === 'left' ? ':---' : a === 'right' ? '---:' : a === 'center' ? ':---:' : '---'
  })
  const line = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`
  return [line(node.header.map(cell)), line(sep), ...node.rows.map(r => line(r.map(cell)))].join('\n')
}

const indentLines = (text: string, first: string, rest: string): string =>
  text
    .split('\n')
    .map((l, i) => (i === 0 ? first + l : l === '' ? l : rest + l))
    .join('\n')

const itemMarkdown = (item: ListItem, marker: string): string => {
  const task = item.checked === null ? '' : item.checked ? '[x] ' : '[ ] '
  const parts: string[] = []
  let prevList = false
  item.children.forEach((child, i) => {
    const md = blockMarkdown(child)
    const isList = child.type === 'list'
    if (i > 0) parts.push(isList || prevList ? '\n' : '\n\n')
    parts.push(md)
    prevList = isList
  })
  const body = parts.join('')
  return indentLines(task + body, marker + ' ', ' '.repeat(marker.length + 1))
}

export const listMarkdown = (node: Extract<Block, { type: 'list' }>): string =>
  node.items.map((item, i) => itemMarkdown(item, node.ordered ? `${node.start + i}.` : '-')).join('\n')

export const blocksMarkdown = (blocks: readonly Block[]): string => blocks.map(blockMarkdown).join('\n\n')

export const blockMarkdown = (block: Block): string => {
  switch (block.type) {
    case 'heading':
      return `${'#'.repeat(block.depth)} ${inlineMarkdown(block.children)}`
    case 'paragraph':
      return inlineMarkdown(block.children).replace(/<br>/g, '\n')
    case 'code': {
      const fence = block.value.includes('```') ? '````' : '```'
      return `${fence}${block.lang ?? ''}${block.meta ? ' ' + block.meta : ''}\n${block.value}\n${fence}`
    }
    case 'quote':
      return indentLines(blocksMarkdown(block.children), '> ', '> ').replace(/^$/gm, '>')
    case 'alert':
      return `> [!${ALERT_TAG[block.kind]}]\n${indentLines(blocksMarkdown(block.children), '> ', '> ')}`.replace(/^$/gm, '>')
    case 'list':
      return listMarkdown(block)
    case 'table':
      return tableMarkdown(block)
    case 'rule':
      return '---'
    case 'details':
      return `<details>\n<summary>${block.summary}</summary>\n\n${blocksMarkdown(block.children)}\n\n</details>`
    case 'math':
      return `$$\n${block.value}\n$$`
    case 'html':
      return block.value
    case 'footnotes':
      return block.items.map(it => indentLines(blocksMarkdown(it.children), `[^${it.label}]: `, '    ')).join('\n')
  }
}
