export type ContextAlert = '70' | '85' | '95'

const THRESHOLDS: [ContextAlert, number][] = [
  ['70', 70],
  ['85', 85],
  ['95', 95],
]

export const contextAlerts = (prevPercent: number, percent: number): ContextAlert[] =>
  THRESHOLDS.filter(([, t]) => prevPercent < t && percent >= t).map(([k]) => k)

export const resetCountdown = (resetsAtIso: string, nowMs: number): string => {
  const at = Date.parse(resetsAtIso)
  if (Number.isNaN(at)) return ''
  const ms = at - nowMs
  if (ms <= 0) return 'now'
  const totalMin = Math.floor(ms / 60000)
  if (totalMin < 1) return '<1m'
  const d = Math.floor(totalMin / 1440)
  const h = Math.floor((totalMin % 1440) / 60)
  const m = totalMin % 60
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}
