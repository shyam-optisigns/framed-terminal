export type RgbTriple = readonly [number, number, number]

export type ColorDepth = 'truecolor' | '256' | '16'

const ANSI16_NAMES = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'blackBright',
  'redBright',
  'greenBright',
  'yellowBright',
  'blueBright',
  'magentaBright',
  'cyanBright',
  'whiteBright',
] as const

const ANSI16_RGB: readonly RgbTriple[] = [
  [0, 0, 0],
  [205, 49, 49],
  [13, 188, 121],
  [229, 229, 16],
  [36, 114, 200],
  [188, 63, 188],
  [17, 168, 205],
  [229, 229, 229],
  [102, 102, 102],
  [241, 76, 76],
  [35, 209, 139],
  [245, 245, 67],
  [59, 142, 234],
  [214, 112, 214],
  [41, 184, 219],
  [255, 255, 255],
]

const CUBE_STEPS = [0, 95, 135, 175, 215, 255]

const clamp = (n: number): number => Math.max(0, Math.min(255, Math.round(n)))

const hex2 = (n: number): string => clamp(n).toString(16).padStart(2, '0')

export const toHex = (rgb: RgbTriple): string => `#${hex2(rgb[0])}${hex2(rgb[1])}${hex2(rgb[2])}`

export const parseColor = (input: string): RgbTriple | null => {
  const ansi = /^ansi256\((\d{1,3})\)$/.exec(input.trim())
  if (ansi) return xtermRgb(Number(ansi[1]))
  const s = input.trim()
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(s)
  if (hex) {
    const h = hex[1] as string
    if (h.length === 3) {
      return [parseInt(h.charAt(0) + h.charAt(0), 16), parseInt(h.charAt(1) + h.charAt(1), 16), parseInt(h.charAt(2) + h.charAt(2), 16)]
    }
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  const fn = /^rgb\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)$/i.exec(s)
  if (fn) return [clamp(Number(fn[1])), clamp(Number(fn[2])), clamp(Number(fn[3]))]
  const idx = ANSI16_NAMES.findIndex(n => n.toLowerCase() === s.toLowerCase())
  if (idx >= 0) return ANSI16_RGB[idx] as RgbTriple
  return null
}

const channel = (v: number): number => {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export const relativeLuminance = (color: string): number => {
  const rgb = parseColor(color)
  if (!rgb) return 0
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
}

export const contrastRatio = (a: string, b: string): number => {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const hi = Math.max(la, lb)
  const lo = Math.min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
}

const dist = (a: RgbTriple, b: RgbTriple): number => {
  const dr = a[0] - b[0]
  const dg = a[1] - b[1]
  const db = a[2] - b[2]
  return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11
}

const nearestStep = (v: number): number => {
  let best = 0
  for (let i = 1; i < CUBE_STEPS.length; i++) {
    if (Math.abs((CUBE_STEPS[i] as number) - v) < Math.abs((CUBE_STEPS[best] as number) - v)) best = i
  }
  return best
}

const xtermRgb = (index: number): RgbTriple | null => {
  if (index < 0 || index > 255) return null
  if (index < 16) return (ANSI16_RGB[index] as RgbTriple | undefined) ?? null
  if (index >= 232) {
    const v = 8 + (index - 232) * 10
    return [v, v, v]
  }
  const n = index - 16
  return [CUBE_STEPS[Math.floor(n / 36)] as number, CUBE_STEPS[Math.floor(n / 6) % 6] as number, CUBE_STEPS[n % 6] as number]
}

export const nearestXterm256 = (rgb: RgbTriple): { index: number; rgb: RgbTriple } => {
  const ri = nearestStep(rgb[0])
  const gi = nearestStep(rgb[1])
  const bi = nearestStep(rgb[2])
  const cube: RgbTriple = [CUBE_STEPS[ri] as number, CUBE_STEPS[gi] as number, CUBE_STEPS[bi] as number]
  const cubeIndex = 16 + 36 * ri + 6 * gi + bi
  const avg = (rgb[0] + rgb[1] + rgb[2]) / 3
  const grayStep = Math.max(0, Math.min(23, Math.round((avg - 8) / 10)))
  const grayValue = 8 + grayStep * 10
  const gray: RgbTriple = [grayValue, grayValue, grayValue]
  if (dist(rgb, gray) < dist(rgb, cube)) return { index: 232 + grayStep, rgb: gray }
  return { index: cubeIndex, rgb: cube }
}

export const nearestAnsi16 = (rgb: RgbTriple): string => {
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < ANSI16_RGB.length; i++) {
    const d = dist(rgb, ANSI16_RGB[i] as RgbTriple)
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return ANSI16_NAMES[best] as string
}

export const downsample = (color: string, depth: ColorDepth): string => {
  const rgb = parseColor(color)
  if (!rgb) return color
  if (depth === 'truecolor') return toHex(rgb)
  if (depth === '256') return `ansi256(${nearestXterm256(rgb).index})`
  return nearestAnsi16(rgb)
}

export const ensureContrast = (fg: string, bg: string, min: number): string => {
  const rgb = parseColor(fg)
  if (!rgb) return fg
  if (contrastRatio(fg, bg) >= min) return toHex(rgb)
  const bgLum = relativeLuminance(bg)
  const target: RgbTriple = bgLum < 0.5 ? [255, 255, 255] : [0, 0, 0]
  for (let step = 1; step <= 100; step++) {
    const t = step / 100
    const mixed: RgbTriple = [
      rgb[0] + (target[0] - rgb[0]) * t,
      rgb[1] + (target[1] - rgb[1]) * t,
      rgb[2] + (target[2] - rgb[2]) * t,
    ]
    const hex = toHex(mixed)
    if (contrastRatio(hex, bg) >= min) return hex
  }
  return toHex(target)
}

export const mix = (a: string, b: string, t: number): string => {
  const ra = parseColor(a)
  const rb = parseColor(b)
  if (!ra || !rb) return a
  const w = Math.max(0, Math.min(1, t))
  return toHex([ra[0] * w + rb[0] * (1 - w), ra[1] * w + rb[1] * (1 - w), ra[2] * w + rb[2] * (1 - w)])
}

export const bgTint = (fg: string, bg: string, t: number, depth: ColorDepth = 'truecolor'): string => {
  const hex = mix(fg, bg, t)
  return depth === '256' ? downsample(hex, '256') : hex
}
