import type { AlertKind, Block, Inline, ListItem } from '../contracts'
import type { MdNode } from '../vendor/mdast'
import { fromMarkdown } from '../vendor/mdast'
import { foldInlineHtml } from './html'
import { isTex, texToUnicode } from './tex'

const ALERT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\n?/i
const DETAILS_OPEN_RE = /^\s*<details(\s[^>]*)?>/i
const SUMMARY_RE = /<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary>/i
const FENCE_OPEN_RE = /^[`~]{3,}/

type Ctx = { source: string; defs: Map<string, string> }

export function parseMdast(source: string): MdNode {
  return fromMarkdown(source)
}

export function collectDefinitions(node: MdNode, defs: Map<string, string>): void {
  if (node.type === 'definition' && node.identifier && node.url !== undefined) {
    if (!defs.has(node.identifier)) defs.set(node.identifier, node.url)
    return
  }
  if (node.children) for (const child of node.children) collectDefinitions(child, defs)
}

export function toBlocks(root: MdNode, source: string): Block[] {
  const defs = new Map<string, string>()
  collectDefinitions(root, defs)
  return convertNodes(root.children ?? [], { source, defs }, true)
}

export function convertNodes(nodes: MdNode[], ctx: Ctx, withFootnotes: boolean): Block[] {
  const out: Block[] = []
  const footnotes: { label: string; children: Block[] }[] = []
  let i = 0
  while (i < nodes.length) {
    const node = nodes[i]!
    if (node.type === 'footnoteDefinition') {
      footnotes.push({
        label: node.label ?? node.identifier ?? '',
        children: convertNodes(node.children ?? [], ctx, false),
      })
      i++
      continue
    }
    if (node.type === 'html' && DETAILS_OPEN_RE.test(node.value ?? '')) {
      const consumed = convertDetails(nodes, i, ctx)
      out.push(...consumed.blocks)
      i = consumed.next
      continue
    }
    const block = convertBlock(node, ctx)
    if (block) out.push(block)
    i++
  }
  if (withFootnotes && footnotes.length > 0) out.push({ type: 'footnotes', items: footnotes })
  return out
}

function detailsDelta(html: string): number {
  let depth = 0
  const re = /<(\/?)details(?:\s[^>]*)?>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) depth += m[1] ? -1 : 1
  return depth
}

export function htmlDetailsDepth(node: MdNode): number {
  return node.type === 'html' ? detailsDelta(node.value ?? '') : 0
}

function parseInner(text: string, ctx: Ctx): Block[] {
  if (text.trim() === '') return []
  const inner = fromMarkdown(text)
  return convertNodes(inner.children ?? [], { source: text, defs: ctx.defs }, true)
}

function convertDetails(nodes: MdNode[], index: number, ctx: Ctx): { blocks: Block[]; next: number } {
  const first = nodes[index]!
  const firstValue = first.value ?? ''
  const openMatch = DETAILS_OPEN_RE.exec(firstValue)!
  let depth = detailsDelta(firstValue)
  let afterOpen = firstValue.slice(openMatch[0].length)

  let summary = 'Details'
  const sm = SUMMARY_RE.exec(afterOpen)
  if (sm) {
    summary = stripTags(sm[1]!).trim() || 'Details'
    afterOpen = afterOpen.slice(0, sm.index) + afterOpen.slice(sm.index + sm[0].length)
  }

  if (depth <= 0) {
    const closeAt = lastCloseIndex(afterOpen)
    const inner = closeAt >= 0 ? afterOpen.slice(0, closeAt) : afterOpen
    const rest = closeAt >= 0 ? afterOpen.slice(closeAt + '</details>'.length) : ''
    const blocks: Block[] = [{ type: 'details', summary, children: parseInner(inner.trim(), ctx) }]
    if (rest.trim()) blocks.push(...parseInner(rest.trim(), ctx))
    return { blocks, next: index + 1 }
  }

  const children: Block[] = []
  const lead = afterOpen.trim()
  if (lead) children.push(...parseInner(lead, ctx))
  const trailing: Block[] = []
  let i = index + 1
  const body: MdNode[] = []
  let closed = false
  while (i < nodes.length) {
    const node = nodes[i]!
    if (node.type === 'html') {
      const value = node.value ?? ''
      const delta = detailsDelta(value)
      if (depth + delta <= 0 && /<\/details>/i.test(value)) {
        const closeAt = lastCloseIndex(value)
        const before = value.slice(0, closeAt)
        const after = value.slice(closeAt + '</details>'.length)
        children.push(...convertNodes(body, ctx, false))
        if (before.trim()) children.push(...parseInner(before.trim(), ctx))
        if (after.trim()) trailing.push(...parseInner(after.trim(), ctx))
        closed = true
        i++
        break
      }
      depth += delta
    }
    body.push(node)
    i++
  }
  if (!closed) children.push(...convertNodes(body, ctx, false))
  return { blocks: [{ type: 'details', summary, children }, ...trailing], next: i }
}

function lastCloseIndex(text: string): number {
  return text.toLowerCase().lastIndexOf('</details>')
}

function stripTags(text: string): string {
  return text.replace(/<[^>]*>/g, '')
}

function convertBlock(node: MdNode, ctx: Ctx): Block | null {
  switch (node.type) {
    case 'heading':
      return {
        type: 'heading',
        depth: Math.min(6, Math.max(1, node.depth ?? 1)) as 1 | 2 | 3 | 4 | 5 | 6,
        children: convertInlines(node.children ?? [], ctx),
      }
    case 'paragraph':
      return { type: 'paragraph', children: convertInlines(node.children ?? [], ctx) }
    case 'code':
      return {
        type: 'code',
        lang: node.lang || null,
        meta: node.meta || null,
        value: node.value ?? '',
        isOpen: isOpenFence(node, ctx.source),
      }
    case 'blockquote':
      return convertQuote(node, ctx)
    case 'list':
      return {
        type: 'list',
        ordered: node.ordered === true,
        start: node.ordered ? (node.start ?? 1) : 1,
        items: (node.children ?? []).map((item): ListItem => ({
          checked: item.checked ?? null,
          children: convertNodes(item.children ?? [], ctx, false),
        })),
      }
    case 'table': {
      const rows = (node.children ?? []).map((row) =>
        (row.children ?? []).map((cell) => convertInlines(cell.children ?? [], ctx)),
      )
      return {
        type: 'table',
        align: node.align ?? [],
        header: rows[0] ?? [],
        rows: rows.slice(1),
      }
    }
    case 'thematicBreak':
      return { type: 'rule' }
    case 'math':
      return { type: 'math', value: node.value ?? '' }
    case 'html':
      return { type: 'html', value: node.value ?? '' }
    default:
      return null
  }
}

function convertQuote(node: MdNode, ctx: Ctx): Block {
  const kids = node.children ?? []
  const first = kids[0]
  if (first && first.type === 'paragraph') {
    const lead = first.children?.[0]
    if (lead && lead.type === 'text') {
      const m = ALERT_RE.exec(lead.value ?? '')
      if (m) {
        const kind = m[1]!.toLowerCase() as AlertKind
        const remainder = (lead.value ?? '').slice(m[0].length)
        let inlines = first.children!.slice(1)
        if (remainder === '' && inlines[0]?.type === 'break') inlines = inlines.slice(1)
        const head: MdNode[] = remainder === '' ? inlines : [{ ...lead, value: remainder }, ...inlines]
        const children: Block[] = []
        if (head.length > 0) children.push({ type: 'paragraph', children: convertInlines(head, ctx) })
        children.push(...convertNodes(kids.slice(1), ctx, false))
        return { type: 'alert', kind, children }
      }
    }
  }
  return { type: 'quote', children: convertNodes(kids, ctx, false) }
}

function isOpenFence(node: MdNode, source: string): boolean {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start === undefined || end === undefined) return false
  const raw = source.slice(start, end)
  const open = FENCE_OPEN_RE.exec(raw)
  if (!open) return false
  const marker = open[0]
  const ch = marker[0]!
  const lines = raw.split('\n')
  if (lines.length < 2) return true
  const last = lines[lines.length - 1]!.replace(/^[ \t>]*/, '').trimEnd()
  if (last.length < marker.length) return true
  for (const c of last) if (c !== ch) return true
  return false
}

export function convertInlines(nodes: MdNode[], ctx: Ctx): Inline[] {
  const out: Inline[] = []
  for (const node of nodes) {
    const inline = convertInline(node, ctx)
    if (inline === null) continue
    if (Array.isArray(inline)) out.push(...inline)
    else out.push(inline)
  }
  return foldInlineHtml(out)
}

function convertInline(node: MdNode, ctx: Ctx): Inline | Inline[] | null {
  switch (node.type) {
    case 'text':
      return { type: 'text', value: node.value ?? '' }
    case 'strong':
      return { type: 'strong', children: convertInlines(node.children ?? [], ctx) }
    case 'emphasis':
      return { type: 'emphasis', children: convertInlines(node.children ?? [], ctx) }
    case 'delete':
      return { type: 'delete', children: convertInlines(node.children ?? [], ctx) }
    case 'inlineCode':
      return { type: 'code', value: node.value ?? '' }
    case 'inlineMath': {
      const tex = node.value ?? ''
      if (!isTex(tex)) return { type: 'text', value: `$${tex}$` }
      return { type: 'emphasis', children: [{ type: 'text', value: texToUnicode(tex) }] }
    }
    case 'link':
      return { type: 'link', href: node.url ?? '', children: convertInlines(node.children ?? [], ctx) }
    case 'linkReference': {
      const href = ctx.defs.get(node.identifier ?? '')
      const children = convertInlines(node.children ?? [], ctx)
      return href === undefined ? children : { type: 'link', href, children }
    }
    case 'image':
      return { type: 'image', src: node.url ?? '', alt: node.alt ?? '' }
    case 'imageReference':
      return { type: 'image', src: ctx.defs.get(node.identifier ?? '') ?? '', alt: node.alt ?? '' }
    case 'break':
      return { type: 'break' }
    case 'footnoteReference':
      return { type: 'footnoteRef', label: node.label ?? node.identifier ?? '' }
    case 'html':
      return { type: 'html', value: node.value ?? '' }
    default:
      return node.children ? convertInlines(node.children, ctx) : null
  }
}
