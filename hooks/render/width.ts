const ZERO: readonly (readonly [number, number])[] = [
  [0x0300, 0x036f],
  [0x0483, 0x0489],
  [0x0591, 0x05bd],
  [0x0610, 0x061a],
  [0x064b, 0x065f],
  [0x0e31, 0x0e31],
  [0x0e34, 0x0e3a],
  [0x0e47, 0x0e4e],
  [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2064],
  [0x20d0, 0x20ff],
  [0xfe00, 0xfe0f],
  [0xfe20, 0xfe2f],
  [0xfeff, 0xfeff],
  [0xe0100, 0xe01ef],
]

const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x231a, 0x231b],
  [0x2329, 0x232a],
  [0x23e9, 0x23ec],
  [0x23f0, 0x23f0],
  [0x23f3, 0x23f3],
  [0x25fd, 0x25fe],
  [0x2614, 0x2615],
  [0x2648, 0x2653],
  [0x267f, 0x267f],
  [0x2693, 0x2693],
  [0x26a1, 0x26a1],
  [0x26aa, 0x26ab],
  [0x26bd, 0x26be],
  [0x26c4, 0x26c5],
  [0x26ce, 0x26ce],
  [0x26d4, 0x26d4],
  [0x26ea, 0x26ea],
  [0x26f2, 0x26f3],
  [0x26f5, 0x26f5],
  [0x26fa, 0x26fa],
  [0x26fd, 0x26fd],
  [0x2705, 0x2705],
  [0x270a, 0x270b],
  [0x2728, 0x2728],
  [0x274c, 0x274c],
  [0x274e, 0x274e],
  [0x2753, 0x2755],
  [0x2757, 0x2757],
  [0x2795, 0x2797],
  [0x27b0, 0x27b0],
  [0x27bf, 0x27bf],
  [0x2b1b, 0x2b1c],
  [0x2b50, 0x2b50],
  [0x2b55, 0x2b55],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f004, 0x1f004],
  [0x1f0cf, 0x1f0cf],
  [0x1f18e, 0x1f18e],
  [0x1f191, 0x1f19a],
  [0x1f200, 0x1f2ff],
  [0x1f300, 0x1f64f],
  [0x1f680, 0x1f6ff],
  [0x1f7e0, 0x1f7eb],
  [0x1f900, 0x1f9ff],
  [0x1fa70, 0x1faff],
  [0x20000, 0x3fffd],
]

const inRanges = (cp: number, ranges: readonly (readonly [number, number])[]): boolean => {
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const r = ranges[mid]!
    if (cp < r[0]) hi = mid - 1
    else if (cp > r[1]) lo = mid + 1
    else return true
  }
  return false
}

export const charWidth = (cp: number): number => {
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0
  if (cp < 0x300) return 1
  if (inRanges(cp, ZERO)) return 0
  if (inRanges(cp, WIDE)) return 2
  return 1
}

const isModifier = (cp: number): boolean => cp >= 0x1f3fb && cp <= 0x1f3ff

export const strWidth = (s: string): number => {
  let w = 0
  let prev = 0
  let joined = false
  for (const ch of s) {
    const cp = ch.codePointAt(0)!
    if (cp === 0x200d) {
      joined = prev > 0x7f
      prev = cp
      continue
    }
    if (joined) {
      joined = false
      if (cp > 0x7f) {
        prev = cp
        continue
      }
    }
    if (cp === 0xfe0f && prev > 0 && charWidth(prev) === 1) w += 1
    else if (isModifier(cp) && prev > 0x7f && charWidth(prev) === 2) w += 0
    else w += charWidth(cp)
    prev = cp
  }
  return w
}

export const sliceByWidth = (s: string, max: number): [string, string] => {
  let w = 0
  let i = 0
  let joined = false
  for (const ch of s) {
    const cp = ch.codePointAt(0)!
    let cw = charWidth(cp)
    if (joined && cp > 0x7f) cw = 0
    joined = cp === 0x200d
    if (w + cw > max && i > 0) break
    w += cw
    i += ch.length
  }
  while (i < s.length) {
    const cp = s.codePointAt(i)!
    if (charWidth(cp) !== 0) break
    i += cp > 0xffff ? 2 : 1
  }
  return [s.slice(0, i), s.slice(i)]
}

export const spaces = (n: number): string => (n > 0 ? ' '.repeat(n) : '')

export const repeat = (ch: string, n: number): string => (n > 0 ? ch.repeat(n) : '')

export type Align = 'left' | 'center' | 'right' | null

export const padSplit = (slack: number, align: Align): [number, number] => {
  if (slack <= 0) return [0, 0]
  if (align === 'right') return [slack, 0]
  if (align === 'center') {
    const left = Math.floor(slack / 2)
    return [left, slack - left]
  }
  return [0, slack]
}

export const padTo = (s: string, width: number, align: Align): string => {
  const [l, r] = padSplit(width - strWidth(s), align)
  return spaces(l) + s + spaces(r)
}

export const longestWord = (s: string): number => {
  let best = 0
  for (const word of s.split(/\s+/)) {
    const w = strWidth(word)
    if (w > best) best = w
  }
  return best
}

export const widestChar = (s: string): number => {
  let best = 0
  for (const ch of s) {
    const w = charWidth(ch.codePointAt(0)!)
    if (w > best) best = w
  }
  return best
}
