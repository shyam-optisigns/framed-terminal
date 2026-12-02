import type { Inline } from '../contracts'
import { toSub, toSup } from './tex'

const TAG_RE = /^<(\/)?(b|strong|i|em|code|kbd|sub|sup|a|br|img|u|s|del|mark)((?:\s[^<>]*)?)\/?>$/i

type Frame = { tag: string; attrs: string; raw: string; children: Inline[] }

const attr = (attrs: string, name: string): string | null => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs)
  return m ? (m[1] ?? m[2] ?? '') : null
}

const plainOf = (nodes: readonly Inline[]): string => {
  let out = ''
  for (const n of nodes) {
    if (n.type === 'text' || n.type === 'code' || n.type === 'html') out += n.value
    else if ('children' in n) out += plainOf(n.children)
  }
  return out
}

const build = (f: Frame): Inline[] => {
  const kids = f.children
  switch (f.tag) {
    case 'b':
    case 'strong':
      return [{ type: 'strong', children: kids }]
    case 'i':
    case 'em':
      return [{ type: 'emphasis', children: kids }]
    case 's':
    case 'del':
      return [{ type: 'delete', children: kids }]
    case 'code':
      return [{ type: 'code', value: plainOf(kids) }]
    case 'kbd':
      return [{ type: 'strong', children: [{ type: 'text', value: `[${plainOf(kids)}]` }] }]
    case 'sub': {
      const body = plainOf(kids)
      return [{ type: 'text', value: toSub(body) ?? `_(${body})` }]
    }
    case 'sup': {
      const body = plainOf(kids)
      return [{ type: 'text', value: toSup(body) ?? `^(${body})` }]
    }
    case 'a': {
      const href = attr(f.attrs, 'href')
      return href === null ? kids : [{ type: 'link', href, children: kids }]
    }
    case 'u':
    case 'mark':
      return [{ type: 'strong', children: kids }]
    default:
      return kids
  }
}

const raw = (value: string): Inline => ({ type: 'html', value })

export const foldInlineHtml = (nodes: Inline[]): Inline[] => {
  if (!nodes.some(n => n.type === 'html')) return nodes
  const root: Frame = { tag: '', attrs: '', raw: '', children: [] }
  const stack: Frame[] = [root]
  const top = (): Frame => stack[stack.length - 1]!
  for (const n of nodes) {
    if (n.type !== 'html') {
      top().children.push(n)
      continue
    }
    const m = TAG_RE.exec(n.value.trim())
    if (!m) {
      top().children.push(n)
      continue
    }
    const closing = m[1] === '/'
    const tag = m[2]!.toLowerCase()
    const attrs = m[3] ?? ''
    if (tag === 'br') {
      if (!closing) top().children.push({ type: 'break' })
      continue
    }
    if (tag === 'img') {
      if (closing) continue
      top().children.push({ type: 'image', src: attr(attrs, 'src') ?? '', alt: attr(attrs, 'alt') ?? '' })
      continue
    }
    if (!closing) {
      stack.push({ tag, attrs, raw: n.value, children: [] })
      continue
    }
    let idx = -1
    for (let i = stack.length - 1; i > 0; i--) {
      if (stack[i]!.tag === tag) {
        idx = i
        break
      }
    }
    if (idx < 0) {
      top().children.push(n)
      continue
    }
    while (stack.length - 1 > idx) {
      const dangling = stack.pop()!
      top().children.push(raw(dangling.raw), ...dangling.children)
    }
    const done = stack.pop()!
    top().children.push(...build(done))
  }
  while (stack.length > 1) {
    const dangling = stack.pop()!
    top().children.push(raw(dangling.raw), ...dangling.children)
  }
  return root.children
}
