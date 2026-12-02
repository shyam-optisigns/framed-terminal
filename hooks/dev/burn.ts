import { formatDuration } from './turnSummary'

export type UsageSample = { at: number; percent: number; kind: string }
export type CostSample = { at: number; usd: number }

export type Projection = { hitsAt?: number; beforeReset: boolean; text: string }

const HOUR = 3600000
const MIN = 60000
const RESET_DROP = 5

export const pushSample = <T extends { at: number }>(ring: readonly T[], sample: T, cap = 240): T[] => [...ring, sample].slice(-cap)

const trailingRun = <T extends { at: number }>(list: readonly T[], value: (x: T) => number): T[] => {
  let start = 0
  for (let i = 1; i < list.length; i++) if (value(list[i]!) < value(list[i - 1]!) - RESET_DROP) start = i
  return list.slice(start)
}

const slope = <T extends { at: number }>(run: readonly T[], value: (x: T) => number, minSpanMs: number): number | null => {
  if (run.length < 2) return null
  const first = run[0]!
  const last = run[run.length - 1]!
  const span = last.at - first.at
  if (span < minSpanMs) return null
  return Math.max(0, ((value(last) - value(first)) / span) * HOUR)
}

export const burnRate = (samples: readonly UsageSample[], kind: string, now: number, windowMs = 45 * MIN): number | null => {
  const inWindow = samples.filter(s => s.kind === kind && s.at <= now && s.at >= now - windowMs).sort((a, b) => a.at - b.at)
  return slope(trailingRun(inWindow, s => s.percent), s => s.percent, 2 * MIN)
}

export const costBurn = (samples: readonly CostSample[], now: number, windowMs = 45 * MIN): number | null => {
  const inWindow = samples.filter(s => s.at <= now && s.at >= now - windowMs).sort((a, b) => a.at - b.at)
  return slope(trailingRun(inWindow, s => s.usd * 100), s => s.usd, 2 * MIN)
}

export const projectLimit = (current: number, rate: number | null, resetsAt: number | undefined, now: number): Projection => {
  if (current >= 100) return { hitsAt: now, beforeReset: resetsAt === undefined || resetsAt > now, text: 'limit reached' }
  if (rate === null || rate < 0.5) return { beforeReset: false, text: 'safe until reset' }
  const hitsAt = now + ((100 - current) / rate) * HOUR
  const beforeReset = resetsAt !== undefined && hitsAt < resetsAt
  if (resetsAt !== undefined && !beforeReset) return { hitsAt, beforeReset, text: 'safe until reset' }
  return { hitsAt, beforeReset, text: `at this pace you hit 100% in ${formatDuration(hitsAt - now)}` }
}

export type BurnChipInput = { label: string; percent: number; rate: number | null; resetsAt?: number; now: number }

export type BurnChipData = { text: string; warning: boolean }

export const burnChipData = (input: BurnChipInput): BurnChipData => {
  const base = `${input.label} ${Math.round(input.percent)}%`
  if (input.rate === null || input.rate < 0.5) return { text: base, warning: false }
  const p = projectLimit(input.percent, input.rate, input.resetsAt, input.now)
  const arrow = input.rate >= 10 ? '↗' : '→'
  const rate = `${arrow} ${Math.round(input.rate)}%/h`
  if (p.hitsAt !== undefined && p.beforeReset) return { text: `${base} ${rate} · limit in ${formatDuration(p.hitsAt - input.now)}`, warning: true }
  return { text: `${base} ${rate}`, warning: false }
}

export const costRateText = (rate: number | null): string => (rate === null || rate < 0.01 ? '' : `$${rate.toFixed(2)}/h`)
