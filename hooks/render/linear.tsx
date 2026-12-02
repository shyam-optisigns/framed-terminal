import type { RenderNode } from 'claude-code'
import type { AlertKind, Block, Inline, ListItem, RenderCtx } from '../contracts'
import { isDiagramLang } from './diagram'

const ALERT_LABEL: Record<AlertKind, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
}

export const inlineText = (nodes: Inline[]): string => {
  let out = ''
  for (const n of nodes) {
    switch (n.type) {
      case 'text':
      case 'code':
      case 'html':
        out += n.value
        break
      case 'strong':
      case 'emphasis':
      case 'delete':
        out += inlineText(n.children)
        break
      case 'link': {
        const label = inlineText(n.children)
        out += label === '' || label === n.href ? n.href : `${label} (${n.href})`
        break
      }
      case 'image':
        out += n.alt === '' ? 'Image' : `Image: ${n.alt}`
        break
      case 'break':
        out += ' '
        break
      case 'footnoteRef':
        out += ` footnote ${n.label}`
        break
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

const codeLines = (value: string): string[] => {
  if (value === '') return []
  const lines = value.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

const indentLines = (text: string, pad: string): string =>
  text
    .split('\n')
    .map(l => (l === '' ? l : pad + l))
    .join('\n')

const listText = (ordered: boolean, start: number, items: ListItem[]): string => {
  const head = `List, ${plural(items.length, 'item')}.`
  const rows = items.map((item, i) => {
    const body = blocksText(item.children)
    const marker = ordered ? `${start + i}.` : '-'
    const state = item.checked === null ? '' : item.checked ? 'done: ' : 'not done: '
    const [first = '', ...rest] = body.split('\n')
    return [`${marker} ${state}${first}`, ...rest.map(l => (l === '' ? l : `   ${l}`))].join('\n')
  })
  return [head, ...rows].join('\n')
}

const tableText = (header: Inline[][], rows: Inline[][][]): string => {
  const names = header.map(inlineText)
  const head = `Table, ${plural(names.length, 'column')}, ${plural(rows.length, 'row')}.`
  const lines = rows.map((row, i) => {
    const cells = row.map((cell, c) => {
      const value = inlineText(cell)
      const name = names[c] ?? ''
      return name === '' ? value : `${name} ${value}`
    })
    return `Row ${i + 1}: ${cells.join(', ')}`
  })
  return [head, ...lines].join('\n')
}

const blockText = (b: Block): string => {
  switch (b.type) {
    case 'heading':
      return `Heading level ${b.depth}: ${inlineText(b.children)}`
    case 'paragraph':
      return inlineText(b.children)
    case 'code': {
      if (isDiagramLang(b.lang)) return `Diagram (${b.lang!.toLowerCase()})\nDiagram source follows:\n${b.value}`
      const lines = codeLines(b.value)
      const lang = b.lang ? `${b.lang}, ` : ''
      return [`Code block, ${lang}${plural(lines.length, 'line')}:`, ...lines].join('\n')
    }
    case 'quote':
      return `Quote:\n${indentLines(blocksText(b.children), '  ')}`
    case 'alert':
      return `${ALERT_LABEL[b.kind]}: ${blocksText(b.children)}`
    case 'list':
      return listText(b.ordered, b.start, b.items)
    case 'table':
      return tableText(b.header, b.rows)
    case 'rule':
      return 'Separator'
    case 'details': {
      const inner = blocksText(b.children)
      return inner === '' ? `Collapsed section: ${b.summary}` : `Collapsed section: ${b.summary}\n${inner}`
    }
    case 'math':
      return `Math: ${b.value.trim()}`
    case 'html':
      return b.value.trim()
    case 'footnotes':
      return [
        `Footnotes, ${plural(b.items.length, 'item')}.`,
        ...b.items.map(f => `Footnote ${f.label}: ${blocksText(f.children)}`),
      ].join('\n')
  }
}

const blocksText = (blocks: Block[]): string =>
  blocks
    .map(blockText)
    .filter(s => s !== '')
    .join('\n\n')

export const linearText = (blocks: Block[]): string => blocksText(blocks)

export const renderLinear = (blocks: Block[], ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  const parts = blocks.map(blockText).filter(s => s !== '')
  return (
    <Box flexDirection="column">
      {parts.map((part, i) => (
        <Box key={`lin:${i}`} flexDirection="column" marginBottom={i === parts.length - 1 ? 0 : 1}>
          {part.split('\n').map((line, j) => (
            <Text key={`lin:${i}:${j}`}>{line === '' ? ' ' : line}</Text>
          ))}
        </Box>
      ))}
    </Box>
  )
}
