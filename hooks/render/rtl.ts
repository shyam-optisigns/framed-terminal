import type { Align, Block } from '../contracts'
import { inlinePlain } from './inline'

export const isRtlText = (text: string): boolean => {
  let rtl = 0
  let ltr = 0
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0
    if ((c >= 0x0590 && c <= 0x08ff) || (c >= 0xfb1d && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff)) rtl++
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || (c >= 0xc0 && c <= 0x24f) || (c >= 0x370 && c <= 0x58f) || (c >= 0x900 && c <= 0x1fff)) ltr++
  }
  return rtl > ltr
}

export const hasRtlChars = (text: string): boolean => /[֐-ࣿיִ-﷿ﹰ-﻿]/.test(text)

export const blockPlain = (block: Block): string => {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
      return inlinePlain(block.children)
    case 'list':
      return block.items.map(it => it.children.filter(b => b.type !== 'code').map(blockPlain).join(' ')).join(' ')
    case 'quote':
    case 'alert':
    case 'details':
      return block.children.filter(b => b.type !== 'code').map(blockPlain).join(' ')
    case 'table':
      return [block.header, ...block.rows].map(r => r.map(inlinePlain).join(' ')).join(' ')
    default:
      return ''
  }
}

export const isRtlBlock = (block: Block): boolean => {
  if (block.type === 'code' || block.type === 'math' || block.type === 'html' || block.type === 'rule' || block.type === 'footnotes') return false
  const text = blockPlain(block)
  return hasRtlChars(text) && isRtlText(text)
}

const flipAlign = (a: Align): Align => (a === 'left' ? 'right' : a === 'right' ? 'left' : a)

export const mirrorTable = (node: Extract<Block, { type: 'table' }>): Extract<Block, { type: 'table' }> => ({
  type: 'table',
  align: [...node.align].reverse().map(flipAlign),
  header: [...node.header].reverse(),
  rows: node.rows.map(r => [...r].reverse()),
})
