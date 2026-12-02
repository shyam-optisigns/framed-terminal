export type BgState =
  | { kind: 'background'; id: string }
  | { kind: 'timeout'; ms: number; id?: string }
  | { kind: 'interrupted' }

export type BashLikeResult = {
  backgroundTaskId?: string
  timedOutAfterMs?: number
  interrupted?: boolean
}

export const formatSpan = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total}s`
  const m = Math.floor(total / 60)
  const s = total % 60
  if (m < 60) return s === 0 ? `${m}m` : `${m}m ${s}s`
  const h = Math.floor(m / 60)
  const rm = m % 60
  return rm === 0 ? `${h}h` : `${h}h ${rm}m`
}

export const bgState = (result: BashLikeResult | null | undefined): BgState | null => {
  if (!result) return null
  if (typeof result.timedOutAfterMs === 'number' && result.timedOutAfterMs > 0) {
    return { kind: 'timeout', ms: result.timedOutAfterMs, ...(result.backgroundTaskId ? { id: result.backgroundTaskId } : {}) }
  }
  if (result.backgroundTaskId) return { kind: 'background', id: result.backgroundTaskId }
  if (result.interrupted === true) return { kind: 'interrupted' }
  return null
}

const two = (n: number): string => String(n).padStart(2, '0')

export const clockTime = (at: number): string => {
  const d = new Date(at)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

export type MonitorResult = { taskId?: string; timeoutMs?: number }

export const monitorUntil = (result: MonitorResult, now: number): { id: string; until: string | null } | null => {
  if (!result.taskId) return null
  const ms = result.timeoutMs ?? 0
  return { id: result.taskId, until: ms > 0 ? clockTime(now + ms) : null }
}
