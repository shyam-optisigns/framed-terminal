import type { Block, Inline } from '../contracts'

export type BudgetOptions = { maxChars: number; maxNodes: number }

export type Budgeted = {
  blocks: Block[]
  hiddenBlocks: number
  hiddenChars: number
  clipped: boolean
}

export const DEFAULT_BUDGET: BudgetOptions = { maxChars: 60000, maxNodes: 12000 }

export const CODE_LINE_CAP = 400
export const CODE_LINE_WIDTH = 600
export const TEXT_HEAD = 200
export const TEXT_TAIL = 20

type Cost = { chars: number; nodes: number }

const inlineCost = (inl: readonly Inline[]): Cost => {
  let chars = 0
  let nodes = 0
  for (const n of inl) {
    nodes += 2
    switch (n.type) {
      case 'text':
      case 'code':
      case 'html':
        chars += n.value.length
        nodes += Math.ceil(n.value.length / 400)
        break
      case 'strong':
      case 'emphasis':
      case 'delete':
      case 'link': {
        const c = inlineCost(n.children)
        chars += c.chars
        nodes += c.nodes
        break
      }
      case 'image':
        chars += n.alt.length + 9
        break
    }
  }
  return { chars, nodes }
}

const sum = (a: Cost, b: Cost): Cost => ({ chars: a.chars + b.chars, nodes: a.nodes + b.nodes })

export const blockCost = (block: Block): Cost => {
  switch (block.type) {
    case 'heading':
    case 'paragraph': {
      const c = inlineCost(block.children)
      return { chars: c.chars, nodes: c.nodes + 2 }
    }
    case 'code': {
      const lines = block.value.split('\n').length
      return { chars: block.value.length, nodes: Math.min(lines, CODE_LINE_CAP) * 6 + 8 }
    }
    case 'quote':
    case 'alert':
    case 'details':
      return block.children.reduce((c, b) => sum(c, blockCost(b)), { chars: 0, nodes: 6 })
    case 'list':
      return block.items.reduce((c, it) => it.children.reduce((x, b) => sum(x, blockCost(b)), sum(c, { chars: 0, nodes: 6 })), { chars: 0, nodes: 4 })
    case 'table': {
      let chars = 0
      for (const row of [block.header, ...block.rows]) {
        for (const cell of row) chars += inlineCost(cell).chars + 3
      }
      return { chars, nodes: 30 + (block.rows.length + 1) * 2 }
    }
    case 'math':
      return { chars: block.value.length, nodes: 10 }
    case 'html':
      return { chars: block.value.length, nodes: 3 }
    case 'footnotes':
      return block.items.reduce((c, it) => it.children.reduce((x, b) => sum(x, blockCost(b)), c), { chars: 0, nodes: 4 })
    case 'rule':
      return { chars: 1, nodes: 2 }
  }
}

export const clipCode = (block: Extract<Block, { type: 'code' }>, lineCap = CODE_LINE_CAP): Block[] => {
  const lines = block.value.split('\n')
  const longLine = lines.some(l => l.length > CODE_LINE_WIDTH)
  if (lines.length <= lineCap && !longLine) return [block]
  const kept = lines.slice(0, lineCap).map(l => (l.length > CODE_LINE_WIDTH ? l.slice(0, CODE_LINE_WIDTH) + '…' : l))
  const dropped = Math.max(0, lines.length - lineCap)
  const out: Block[] = [{ ...block, value: kept.join('\n') }]
  if (dropped > 0) out.push({ type: 'html', value: `… ${dropped} more lines not shown (code block has ${lines.length} lines)` })
  return out
}

const clipInlines = (inl: readonly Inline[], room: number): Inline[] => {
  const out: Inline[] = []
  let left = room
  for (const n of inl) {
    if (left <= 0) break
    if (n.type === 'text' || n.type === 'code' || n.type === 'html') {
      if (n.value.length <= left) {
        out.push(n)
        left -= n.value.length
      } else {
        out.push({ ...n, value: n.value.slice(0, left) + '…' })
        left = 0
      }
    } else if (n.type === 'strong' || n.type === 'emphasis' || n.type === 'delete' || n.type === 'link') {
      const inner = clipInlines(n.children, left)
      out.push({ ...n, children: inner })
      left -= inlineCost(inner).chars
    } else {
      out.push(n)
      left -= 1
    }
  }
  return out
}

const shrink = (block: Block, room: Cost): Block[] | null => {
  const nodeRoom = Math.max(0, room.nodes)
  const charRoom = Math.max(0, room.chars)
  if (charRoom < 200 || nodeRoom < 40) return null
  switch (block.type) {
    case 'code':
      return clipCode(block, Math.max(5, Math.min(CODE_LINE_CAP, Math.floor(nodeRoom / 6), Math.floor(charRoom / 40))))
    case 'paragraph':
    case 'heading':
      return [{ ...block, children: clipInlines(block.children, charRoom) }]
    case 'table': {
      const per = Math.max(1, blockCost({ ...block, rows: block.rows.slice(0, 1) }).chars - blockCost({ ...block, rows: [] }).chars)
      const keep = Math.max(1, Math.min(block.rows.length, Math.floor(charRoom / per), Math.floor(nodeRoom / Math.max(1, block.header.length * 6))))
      const hidden = block.rows.length - keep
      const clippedTable: Block = { ...block, rows: block.rows.slice(0, keep) }
      return hidden > 0 ? [clippedTable, { type: 'html', value: `… ${hidden} more rows not drawn` }] : [clippedTable]
    }
    case 'list': {
      const items: typeof block.items = []
      let used = 0
      for (const it of block.items) {
        const c = it.children.reduce((x, b) => sum(x, blockCost(b)), { chars: 0, nodes: 6 })
        if (used + c.chars > charRoom && items.length > 0) break
        items.push(it)
        used += c.chars
      }
      return [{ ...block, items }]
    }
    default:
      return null
  }
}

export const budgetBlocks = (blocks: readonly Block[], opts: BudgetOptions = DEFAULT_BUDGET): Budgeted => {
  const costs = blocks.map(blockCost)
  const totalChars = costs.reduce((n, c) => n + c.chars, 0)
  const totalNodes = costs.reduce((n, c) => n + c.nodes, 0)
  const needsClip = blocks.some(b => b.type === 'code' && (b.value.length > CODE_LINE_CAP * 40 || b.value.split('\n').length > CODE_LINE_CAP))
  if (totalChars <= opts.maxChars && totalNodes <= opts.maxNodes && !needsClip) {
    return { blocks: blocks as Block[], hiddenBlocks: 0, hiddenChars: 0, clipped: false }
  }
  const out: Block[] = []
  let chars = 0
  let nodes = 0
  let clipped = false
  let i = 0
  for (; i < blocks.length; i++) {
    const block = blocks[i]!
    const c = costs[i]!
    const fits = chars + c.chars <= opts.maxChars && nodes + c.nodes <= opts.maxNodes
    if (fits) {
      if (block.type === 'code') {
        const cut = clipCode(block)
        if (cut.length > 1 || cut[0] !== block) clipped = true
        for (const b of cut) out.push(b)
        const used = cut.reduce((x, b) => sum(x, blockCost(b)), { chars: 0, nodes: 0 })
        chars += used.chars
        nodes += used.nodes
      } else {
        out.push(block)
        chars += c.chars
        nodes += c.nodes
      }
      continue
    }
    const part = shrink(block, { chars: opts.maxChars - chars, nodes: opts.maxNodes - nodes })
    if (part) {
      for (const b of part) out.push(b)
      clipped = true
      i++
    }
    break
  }
  let hiddenChars = 0
  for (let k = i; k < blocks.length; k++) hiddenChars += costs[k]!.chars
  return { blocks: out, hiddenBlocks: blocks.length - i, hiddenChars, clipped: clipped || i < blocks.length }
}

export const budgetLabel = (hiddenBlocks: number, hiddenChars: number): string => {
  const kb = hiddenChars >= 1024 ? `${(hiddenChars / 1024).toFixed(hiddenChars >= 10240 ? 0 : 1)} KB` : `${hiddenChars} B`
  return `… ${hiddenBlocks} more ${hiddenBlocks === 1 ? 'block' : 'blocks'} (${kb}) · show all`
}

export const guardText = (text: string, head = TEXT_HEAD, tail = TEXT_TAIL): string => {
  const lines = text.split('\n')
  const cut = lines.length > head + tail + 5
  const kept = cut ? lines.slice(0, head).concat([`… ${lines.length - head - tail} lines omitted …`], lines.slice(lines.length - tail)) : lines
  return kept.map(l => (l.length > CODE_LINE_WIDTH ? l.slice(0, CODE_LINE_WIDTH) + '…' : l)).join('\n')
}
