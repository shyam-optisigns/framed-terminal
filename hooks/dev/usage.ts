export type UsageView = {
  contextPercent: number | null
  contextTokens: number | null
  window: number
  costUsd: number | null
  limits: { kind: string; percent: number; resetsAt?: string }[]
}

export const BLOCKS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█']

export const meter = (percent: number, width: number): string => {
  const filled = Math.round((Math.max(0, Math.min(100, percent)) / 100) * width)
  return '━'.repeat(filled) + '─'.repeat(width - filled)
}

export const levelOf = (percent: number): 'ok' | 'warn' | 'danger' =>
  percent >= 85 ? 'danger' : percent >= 70 ? 'warn' : 'ok'

export const compactTokens = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)

export const limitLabel = (kind: string): string =>
  kind === 'five_hour' ? '5h' : kind === 'seven_day' ? '7d' : kind.replace(/_/g, ' ')

export const sparkline = (values: readonly number[]): string => {
  if (values.length === 0) return ''
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = max - min || 1
  return values.map(v => BLOCKS[Math.min(7, Math.floor(((v - min) / span) * 7.999))]).join('')
}

export const rasterCells = (values: readonly number[], rows: number, color: number): string => {
  const columns = values.length
  const words = new Uint32Array(columns * rows * 3)
  const max = Math.max(1, ...values)
  for (let x = 0; x < columns; x++) {
    const eighths = Math.round(((values[x] ?? 0) / max) * rows * 8)
    for (let y = 0; y < rows; y++) {
      const fromBottom = rows - 1 - y
      const level = Math.max(0, Math.min(8, eighths - fromBottom * 8))
      const i = (y * columns + x) * 3
      words[i] = level === 0 ? 0x20 : (BLOCKS[level - 1] ?? '█').codePointAt(0)!
      words[i + 1] = color
      words[i + 2] = 0x01000000
    }
  }
  return toBase64(new Uint8Array(words.buffer))
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export const toBase64 = (bytes: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1] ?? 0, c = bytes[i + 2] ?? 0
    const n = (a << 16) | (b << 8) | c
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]!
    out += i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63]! : '='
    out += i + 2 < bytes.length ? ALPHABET[n & 63]! : '='
  }
  return out
}
