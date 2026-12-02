import type { Theme, ThemeTokens } from '../contracts'
import { downsample, parseColor, type ColorDepth } from './color'
import { DARK_PRESETS, PRESETS } from './presets'

export type ThemeEnv = {
  NO_COLOR?: string
  FORCE_COLOR?: string
  COLORTERM?: string
  TERM?: string
  TERM_PROGRAM?: string
}

export type ResolveInput = {
  name?: string
  env: ThemeEnv
  overrides?: Partial<Record<keyof ThemeTokens, string>>
  rand?: () => number
}

export const OVERRIDE_KEYS: readonly Exclude<keyof ThemeTokens, 'series'>[] = [
  'background', 'accent', 'text', 'muted', 'heading', 'tableHeader', 'border', 'number', 'path', 'link',
  'inlineCode', 'success', 'warning', 'danger', 'info', 'tip', 'important',
]

export const overridesFromOptions = (options: Record<string, unknown>): Partial<Record<keyof ThemeTokens, string>> => {
  const out: Partial<Record<keyof ThemeTokens, string>> = {}
  for (const key of OVERRIDE_KEYS) {
    const value = options[`${key}Color`]
    if (typeof value === 'string' && parseColor(value.trim()) !== null) out[key] = value.trim()
  }
  return out
}

export const pickRandomPreset = (rand: () => number = Math.random): string => {
  const index = Math.floor(rand() * DARK_PRESETS.length)
  return DARK_PRESETS[Math.max(0, Math.min(DARK_PRESETS.length - 1, Number.isFinite(index) ? index : 0))] as string
}

export type ResolvedTheme = Theme & { depth: ColorDepth }

export const DEFAULT_THEME = 'framed-light'

export const detectDepth = (env: ThemeEnv): ColorDepth => {
  const force = env.FORCE_COLOR
  if (force === '3') return 'truecolor'
  if (force === '2') return '256'
  if (force === '1' || force === 'true' || force === '') return '16'
  const colorterm = (env.COLORTERM ?? '').toLowerCase()
  if (colorterm === 'truecolor' || colorterm === '24bit') return 'truecolor'
  if (env.TERM_PROGRAM === 'Apple_Terminal') return '256'
  if ((env.TERM ?? '').includes('256color')) return '256'
  return '16'
}

export const resolveTheme = (input: ResolveInput): ResolvedTheme => {
  const noColor = typeof input.env.NO_COLOR === 'string' && input.env.NO_COLOR !== ''
  const name = input.name === 'random' ? pickRandomPreset(input.rand) : input.name
  const base = noColor ? PRESETS['mono'] : (name ? PRESETS[name] : undefined) ?? PRESETS[DEFAULT_THEME]
  const theme = base as Theme
  const depth = detectDepth(input.env)
  const merged: Record<string, unknown> = { ...theme.tokens }
  const overrides = input.overrides ?? {}
  for (const key of Object.keys(overrides)) {
    const value = (overrides as Record<string, string | undefined>)[key]
    if (key !== 'series' && typeof value === 'string' && key in merged && parseColor(value.trim()) !== null) merged[key] = value.trim()
  }
  const tokens: Record<string, unknown> = {}
  for (const key of Object.keys(merged)) {
    const value = merged[key]
    tokens[key] = Array.isArray(value)
      ? value.map(v => downsample(String(v), depth))
      : downsample(String(value), depth)
  }
  return {
    name: theme.name,
    isDark: theme.isDark,
    isMono: theme.isMono,
    tokens: tokens as unknown as ThemeTokens,
    depth,
  }
}
