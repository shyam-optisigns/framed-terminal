import type { Block } from '../contracts'
import type { MdNode } from '../vendor/mdast'
import { convertNodes, htmlDetailsDepth, parseMdast, toBlocks } from './toBlocks'

const MAX_CACHE = 200
const MAX_STATES = 8
const DEFINITION_RE = /^[ \t>]{0,8}\[[^\]\n]*\]:/m

type State = { text: string; cut: number; prefix: Block[] }

const cache = new Map<string, Block[]>()
let states: State[] = []

function remember(text: string, blocks: Block[]): void {
  cache.delete(text)
  cache.set(text, blocks)
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
}

function stableCount(nodes: MdNode[]): number {
  let k = nodes.length - 1
  if (k <= 0) return 0
  if (nodes[k - 1]?.type === 'list') k--
  let depth = 0
  const depthAt: number[] = [0]
  for (const node of nodes) {
    depth += htmlDetailsDepth(node)
    depthAt.push(depth)
  }
  while (k > 0 && depthAt[k] !== 0) k--
  return k
}

function lineStart(text: string, offset: number): number {
  return text.lastIndexOf('\n', offset - 1) + 1
}

function parseWithState(text: string): { blocks: Block[]; state: State | null } {
  let base: State | null = null
  for (const s of states) {
    if (text.length >= s.text.length && text.startsWith(s.text)) {
      if (!base || s.text.length > base.text.length) base = s
    }
  }
  const baseCut = base ? base.cut : 0
  const basePrefix = base ? base.prefix : []
  const tailSource = base ? text.slice(baseCut) : text
  const nodes = parseMdast(tailSource).children ?? []
  const ctx = { source: tailSource, defs: new Map<string, string>() }

  let k = stableCount(nodes)
  let rel = 0
  if (k > 0) {
    const startOffset = nodes[k]?.position?.start.offset
    rel = startOffset === undefined ? 0 : lineStart(tailSource, startOffset)
    if (rel <= 0) k = 0
  }
  const stable = k > 0 ? convertNodes(nodes.slice(0, k), ctx, false) : []
  const rest = convertNodes(nodes.slice(k), ctx, true)
  const blocks = basePrefix.concat(stable, rest)
  const prefix = k > 0 ? basePrefix.concat(stable) : basePrefix
  const cut = k > 0 ? baseCut + rel : baseCut
  return { blocks, state: cut > 0 ? { text, cut, prefix } : null }
}

export function parse(text: string): Block[] {
  const hit = cache.get(text)
  if (hit) {
    remember(text, hit)
    return hit
  }
  let blocks: Block[]
  if (text.length === 0) {
    blocks = []
  } else if (DEFINITION_RE.test(text)) {
    states = []
    blocks = toBlocks(parseMdast(text), text)
  } else {
    const result = parseWithState(text)
    blocks = result.blocks
    if (result.state) {
      const st = result.state
      states = states.filter((s) => !st.text.startsWith(s.text))
      states.push(st)
      if (states.length > MAX_STATES) states.shift()
    }
  }
  remember(text, blocks)
  return blocks
}

export function parseFull(text: string): Block[] {
  return text.length === 0 ? [] : toBlocks(parseMdast(text), text)
}

export function clearParseCache(): void {
  cache.clear()
  states = []
}

export type { Block } from '../contracts'
