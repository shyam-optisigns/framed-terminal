import { longestWord, sliceByWidth, strWidth } from './width'

export type Seg = {
  t: string
  bold?: boolean
  italic?: boolean
  strike?: boolean
  dim?: boolean
  underline?: boolean
  color?: string
  href?: string
}

const sameStyle = (a: Seg, b: Seg): boolean =>
  !a.href &&
  !b.href &&
  !!a.bold === !!b.bold &&
  !!a.italic === !!b.italic &&
  !!a.strike === !!b.strike &&
  !!a.dim === !!b.dim &&
  !!a.underline === !!b.underline &&
  a.color === b.color

export const pushSeg = (segs: Seg[], seg: Seg): void => {
  if (seg.t === '') return
  const last = segs[segs.length - 1]
  if (last && sameStyle(last, seg)) last.t += seg.t
  else segs.push({ ...seg })
}

export const segsPlain = (segs: readonly Seg[]): string => segs.map(s => s.t).join('')

export const segsWidth = (segs: readonly Seg[]): number => {
  let w = 0
  for (const s of segs) w += strWidth(s.t)
  return w
}

export const segsLongestWord = (segs: readonly Seg[]): number => longestWord(segsPlain(segs))

const trimEnd = (line: Seg[]): void => {
  while (line.length > 0) {
    const last = line[line.length - 1]!
    const trimmed = last.t.replace(/ +$/, '')
    if (trimmed === '') line.pop()
    else {
      last.t = trimmed
      return
    }
  }
}

export const wrapSegs = (segs: readonly Seg[], width: number): Seg[][] => {
  const w = Math.max(1, width)
  const lines: Seg[][] = [[]]
  let cur = 0
  const line = (): Seg[] => lines[lines.length - 1]!
  const newLine = (): void => {
    trimEnd(line())
    lines.push([])
    cur = 0
  }
  for (const seg of segs) {
    for (const part of seg.t.split(/( +)/)) {
      if (part === '') continue
      if (part[0] === ' ') {
        if (cur > 0 && cur < w) {
          pushSeg(line(), { ...seg, t: ' ' })
          cur += 1
        }
        continue
      }
      let rest = part
      let pw = strWidth(rest)
      if (cur + pw <= w) {
        pushSeg(line(), { ...seg, t: rest })
        cur += pw
        continue
      }
      if (cur > 0) newLine()
      while (pw > w) {
        const [head, tail] = sliceByWidth(rest, w)
        pushSeg(line(), { ...seg, t: head })
        rest = tail
        pw = strWidth(rest)
        newLine()
      }
      if (rest !== '') {
        pushSeg(line(), { ...seg, t: rest })
        cur = pw
      }
    }
  }
  trimEnd(line())
  if (lines.length > 1 && line().length === 0) lines.pop()
  return lines
}
