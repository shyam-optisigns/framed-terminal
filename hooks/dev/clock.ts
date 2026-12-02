export type Clock = 'off' | '24h' | '12h'
export type SentRecord = { text: string; at: number }
export type EndRecord = { durationMs: number; at: number }
export type TurnNote = { durationMs: number; text: string }

const SLACK_MS = 2000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const two = (n: number): string => String(n).padStart(2, '0')

export const promptKey = (text: string): string => text.trim().replace(/\s+/g, ' ').slice(0, 300)

export const withRecord = <T,>(list: readonly T[], record: T, cap = 200): T[] => [...list, record].slice(-cap)

export const sentAt = (records: readonly SentRecord[], text: string, firstDrawnAt: number): number | undefined => {
  const key = promptKey(text)
  let best: number | undefined
  for (const r of records) {
    if (r.text !== key || r.at > firstDrawnAt + SLACK_MS) continue
    if (best === undefined || r.at >= best) best = r.at
  }
  return best
}

export const endedAt = (records: readonly EndRecord[], durationMs: number, firstDrawnAt: number): number | undefined => {
  let best: EndRecord | undefined
  for (const r of records) {
    if (r.at > firstDrawnAt) continue
    const gap = Math.abs(r.durationMs - durationMs)
    if (gap > SLACK_MS) continue
    if (best === undefined || gap <= Math.abs(best.durationMs - durationMs)) best = r
  }
  return best?.at
}

export const matchNote = (notes: readonly TurnNote[], durationMs: number): string | undefined => {
  let best: TurnNote | undefined
  for (const n of notes) {
    const gap = Math.abs(n.durationMs - durationMs)
    if (gap > SLACK_MS) continue
    if (best === undefined || gap <= Math.abs(best.durationMs - durationMs)) best = n
  }
  return best?.text
}

type Parts = { y: number; mo: number; d: number; h: number; mi: number }

const partsOf = (ms: number, tz: number | undefined): Parts => {
  if (tz === undefined) {
    const d = new Date(ms)
    return { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), mi: d.getMinutes() }
  }
  const d = new Date(ms + tz * 60000)
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() }
}

export const clockText = (atMs: number, nowMs: number, clock: Clock, tzOffsetMinutes?: number): string => {
  const a = partsOf(atMs, tzOffsetMinutes)
  const n = partsOf(nowMs, tzOffsetMinutes)
  const time = clock === '12h' ? `${a.h % 12 === 0 ? 12 : a.h % 12}:${two(a.mi)} ${a.h < 12 ? 'AM' : 'PM'}` : `${two(a.h)}:${two(a.mi)}`
  const sameDay = a.y === n.y && a.mo === n.mo && a.d === n.d
  return sameDay ? time : `${MONTHS[a.mo]} ${a.d} ${time}`
}
