import type { GraphicResult } from '../contracts'
import { lru } from './cache'
import { detectKind, stripPreamble } from './meta'
import { items, nums, parse } from './quick'
import { bodyLines, clip } from './text'

export type GraphicPalette = { series: string[]; muted: string; text: string; background: string }
export type GraphicSurface = 'terminal' | 'desktop' | 'vscode' | 'mobile'
export type GraphicAxis = { x: string; y: string; lo?: string; hi?: string; title?: string }
type RasterGraphic = Extract<GraphicResult, { kind: 'raster' }> & { axis?: GraphicAxis }

type SeriesKind = 'bar' | 'line'
type Series = { kind: SeriesKind; name: string; values: number[] }
type Model = { title: string | null; xLabels: string[]; xTitle: string; yTitle: string; yMin: number | null; yMax: number | null; series: Series[]; rows: number }
type Slice = { label: string; value: number }
type Pie = { title: string | null; slices: Slice[] }

const DEFAULT_BG = 0x01000000
const MAX_COLUMNS = 512
const MAX_PLOT = 96
const MAX_GROUP = 8
const MAX_POINTS = 200
const MAX_SLICES = 12
const MAX_SVG = 131072
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

const toBase64 = (bytes: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!
    const b = bytes[i + 1] ?? 0
    const c = bytes[i + 2] ?? 0
    const n = (a << 16) | (b << 8) | c
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]!
    out += i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63]! : '='
    out += i + 2 < bytes.length ? ALPHABET[n & 63]! : '='
  }
  return out
}

const hexNumber = (color: string, fallback = 0x808080): number => {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim())
  if (m) return parseInt(m[1]!, 16)
  const s = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color.trim())
  if (s) return parseInt(s[1]! + s[1]! + s[2]! + s[2]! + s[3]! + s[3]!, 16)
  return fallback
}

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100))

const pick = (palette: GraphicPalette, i: number): string => palette.series[((i % palette.series.length) + palette.series.length) % palette.series.length]!

const escapeXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

class Pixels {
  readonly data: Int32Array
  constructor(readonly width: number, readonly height: number) {
    this.data = new Int32Array(width * height).fill(-1)
  }
  set(x: number, y: number, color: number): void {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.data[y * this.width + x] = color
  }
  line(x0: number, y0: number, x1: number, y1: number, color: number): void {
    const dx = Math.abs(x1 - x0)
    const dy = -Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1
    const sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    let x = x0
    let y = y0
    for (;;) {
      this.set(x, y, color)
      if (x === x1 && y === y1) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x += sx
      }
      if (e2 <= dx) {
        err += dx
        y += sy
      }
    }
  }
  encode(): { rows: number; cells: string } {
    const rows = Math.ceil(this.height / 2)
    const words = new Uint32Array(this.width * rows * 3)
    for (let r = 0; r < rows; r++) {
      for (let x = 0; x < this.width; x++) {
        const top = this.data[2 * r * this.width + x]!
        const bottom = 2 * r + 1 < this.height ? this.data[(2 * r + 1) * this.width + x]! : -1
        const i = (r * this.width + x) * 3
        if (top < 0 && bottom < 0) {
          words[i] = 0x20
          words[i + 1] = 0
          words[i + 2] = DEFAULT_BG
        } else if (bottom < 0) {
          words[i] = 0x2580
          words[i + 1] = top
          words[i + 2] = DEFAULT_BG
        } else if (top < 0) {
          words[i] = 0x2584
          words[i + 1] = bottom
          words[i + 2] = DEFAULT_BG
        } else {
          words[i] = 0x2580
          words[i + 1] = top
          words[i + 2] = bottom
        }
      }
    }
    return { rows, cells: toBase64(new Uint8Array(words.buffer)) }
  }
}

const parseXY = (source: string): Model | null => {
  const model: Model = { title: null, xLabels: [], xTitle: '', yTitle: '', yMin: null, yMax: null, series: [], rows: 10 }
  let range: [number, number] | null = null
  for (const raw of stripPreamble(source).split('\n').slice(1)) {
    const line = raw.trim()
    if (!line) continue
    const title = /^title\s+(?:"([^"]*)"|(.+))$/i.exec(line)
    if (title) {
      model.title = (title[1] ?? title[2] ?? '').trim() || null
      continue
    }
    const cat = /^x-axis\s+(?:"([^"]*)"\s*)?\[([^\]]+)\]/i.exec(line)
    if (cat) {
      model.xTitle = cat[1] ?? ''
      model.xLabels = cat[2]!.split(',').map(s => s.trim().replace(/^"|"$/g, ''))
      continue
    }
    const xr = /^x-axis\s+(?:"([^"]*)"\s+)?(-?\d+(?:\.\d+)?)\s*-->\s*(-?\d+(?:\.\d+)?)/i.exec(line)
    if (xr) {
      model.xTitle = xr[1] ?? ''
      range = [Number(xr[2]), Number(xr[3])]
      continue
    }
    const yr = /^y-axis\s+(?:"([^"]*)"\s+)?(-?\d+(?:\.\d+)?)\s*-->\s*(-?\d+(?:\.\d+)?)/i.exec(line)
    if (yr) {
      model.yTitle = yr[1] ?? ''
      model.yMin = Number(yr[2])
      model.yMax = Number(yr[3])
      continue
    }
    const yt = /^y-axis\s+"([^"]+)"/i.exec(line)
    if (yt) {
      model.yTitle = yt[1]!
      continue
    }
    const s = /^(bar|line)\s+(?:"([^"]*)"\s*)?\[([^\]]*)\]/i.exec(line)
    if (s) {
      const values = nums(s[3]!)
      if (values.length) model.series.push({ kind: s[1]!.toLowerCase() as SeriesKind, name: s[2] ?? '', values })
    }
  }
  if (model.series.length === 0) return null
  const n = Math.max(...model.series.map(s => s.values.length))
  if (model.xLabels.length === 0) {
    model.xLabels = Array.from({ length: n }, (_, i) => (range ? fmt(range[0] + ((range[1] - range[0]) * i) / Math.max(1, n - 1)) : String(i + 1)))
  }
  return model
}

const parseQuick = (lang: string, source: string): Model | null => {
  if (lang === 'sparkline') {
    const values = nums(source)
    if (values.length === 0) return null
    return { title: null, xLabels: values.map((_, i) => String(i + 1)), xTitle: '', yTitle: '', yMin: null, yMax: null, series: [{ kind: 'line', name: '', values }], rows: 4 }
  }
  const spec = parse(source)
  const list = items(spec.data)
  const type = spec.type ?? 'bar'
  const title = spec.title ?? null
  if (type === 'line' || type === 'sparkline') {
    const all = Array.isArray(spec.series) ? (spec.series as number[][]).filter(a => Array.isArray(a) && a.length) : list.length ? [list.map(i => i.value)] : []
    if (all.length === 0) return null
    const n = Math.max(...all.map(a => a.length))
    const labels = list.length === n ? list.map(i => i.label) : Array.from({ length: n }, (_, i) => String(i + 1))
    return { title, xLabels: labels, xTitle: '', yTitle: '', yMin: null, yMax: null, series: all.map((values, i) => ({ kind: 'line', name: all.length > 1 ? `series ${i + 1}` : '', values: values.map(Number) })), rows: type === 'sparkline' ? 4 : 10 }
  }
  if (list.length === 0) return null
  return { title, xLabels: list.map(i => i.label), xTitle: '', yTitle: '', yMin: null, yMax: null, series: [{ kind: 'bar', name: '', values: list.map(i => i.value) }], rows: 10 }
}

const parsePie = (source: string): Pie | null => {
  const lines = bodyLines(source, /^pie\b/i)
  if (lines.length === 0) return null
  let title = /\btitle\s+(.+)$/i.exec(lines[0]!)?.[1]?.trim() ?? ''
  const slices: Slice[] = []
  for (const line of lines.slice(1)) {
    const t = /^\s*title\s+(.+)$/i.exec(line)
    if (t) title = t[1]!.trim()
    const m = /^\s*"([^"]+)"\s*:\s*(-?\d+(?:\.\d+)?)/.exec(line) ?? /^\s*([^:"]+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line)
    if (m && Number(m[2]) > 0) slices.push({ label: m[1]!.trim(), value: Number(m[2]) })
  }
  if (slices.length === 0) return null
  slices.sort((a, b) => b.value - a.value)
  if (slices.length > MAX_SLICES) {
    const rest = slices.splice(MAX_SLICES - 1)
    slices.push({ label: 'other', value: rest.reduce((n, s) => n + s.value, 0) })
  }
  return { title: title || null, slices }
}

type Scale = { lo: number; hi: number; hasBar: boolean; count: number }

const scaleOf = (model: Model): Scale => {
  const all = model.series.flatMap(s => s.values).filter(Number.isFinite)
  const hasBar = model.series.some(s => s.kind === 'bar')
  let lo = model.yMin ?? Math.min(...all, hasBar ? 0 : Infinity)
  let hi = model.yMax ?? Math.max(...all, hasBar ? 0 : -Infinity)
  if (hi <= lo) hi = lo + 1
  if (!Number.isFinite(lo)) lo = 0
  return { lo, hi, hasBar, count: Math.max(...model.series.map(s => s.values.length)) }
}

const modelAlt = (model: Model): string => {
  const kinds = [...new Set(model.series.map(s => s.kind))].join(' and ')
  const first = model.series[0]!
  const pts = first.values.slice(0, 12).map((v, i) => `${model.xLabels[i] ?? i + 1} ${fmt(v)}`).join(', ')
  return `${kinds} chart${model.title ? ` "${model.title}"` : ''}, ${model.series.length} series: ${pts}`.slice(0, 240)
}

const legendOf = (model: Model, palette: GraphicPalette): { label: string; color: string }[] =>
  model.series.length < 2
    ? []
    : model.series.map((s, i) => ({ label: s.name || `${s.kind} ${i + 1}`, color: pick(palette, i) }))

const axisRow = (labels: readonly string[], positions: readonly number[], width: number): string => {
  const out = new Array<string>(width).fill(' ')
  let end = -1
  labels.forEach((label, i) => {
    const at = positions[i]!
    if (at <= end) return
    const room = Math.min(width - at, (positions[i + 1] ?? width) - at - 1)
    const text = clip(label, Math.max(1, room))
    if (room < 1 || at + text.length > width) return
    for (let k = 0; k < text.length; k++) out[at + k] = text[k]!
    end = at + text.length
  })
  return out.join('').trimEnd()
}

const rasterXY = (model: Model, columns: number, palette: GraphicPalette): RasterGraphic | null => {
  const n = Math.max(...model.series.map(s => s.values.length))
  if (n === 0 || n > MAX_POINTS) return null
  const maxW = Math.min(columns, MAX_COLUMNS, MAX_PLOT)
  const scale = scaleOf(model)
  const bars = model.series.filter(s => s.kind === 'bar')
  const k = bars.length
  let group = Math.floor(maxW / n)
  if (scale.hasBar) {
    group = Math.min(MAX_GROUP, group)
    if (group < Math.max(1, k)) return null
  } else group = Math.max(1, Math.min(group, MAX_GROUP * 2))
  const width = scale.hasBar ? group * n : Math.max(Math.min(maxW, 64), n > 1 ? Math.min(maxW, n) : 8)
  if (width < 1 || width > columns) return null
  const rows = model.rows
  const height = rows * 2
  const px = new Pixels(width, height)
  const yOf = (v: number): number => Math.max(0, Math.min(height - 1, Math.round(((scale.hi - v) / (scale.hi - scale.lo)) * (height - 1))))
  const base = yOf(Math.max(scale.lo, Math.min(scale.hi, 0)))
  const muted = hexNumber(palette.muted)
  if (scale.lo < 0) for (let x = 0; x < width; x++) px.set(x, base, muted)
  const snap = (y: number): number => Math.max(0, Math.min(height - 1, Math.round(y / 2) * 2))
  const centers: number[] = []
  for (let i = 0; i < n; i++) centers.push(scale.hasBar ? i * group + Math.floor(group / 2) : n === 1 ? Math.floor(width / 2) : Math.round((i * (width - 1)) / (n - 1)))
  const gap = group >= 3 ? 1 : 0
  const inner = group - gap
  const bw = Math.max(1, Math.floor(inner / Math.max(1, k)))
  const offset = Math.floor((inner - bw * k) / 2)
  model.series.forEach((s, si) => {
    const color = hexNumber(pick(palette, si))
    if (s.kind === 'bar') {
      const j = bars.indexOf(s)
      s.values.forEach((v, i) => {
        if (!Number.isFinite(v)) return
        const y = v >= 0 ? snap(yOf(v)) : yOf(v)
        const from = Math.min(y, base)
        const to = Math.max(y, base)
        for (let x = 0; x < bw; x++) for (let yy = from; yy <= to; yy++) px.set(i * group + offset + j * bw + x, yy, color)
      })
    }
  })
  model.series.forEach((s, si) => {
    if (s.kind !== 'line') return
    const color = hexNumber(pick(palette, si))
    let prev: [number, number] | null = null
    s.values.forEach((v, i) => {
      if (!Number.isFinite(v)) {
        prev = null
        return
      }
      const point: [number, number] = [centers[i]!, yOf(v)]
      if (prev) px.line(prev[0], prev[1], point[0], point[1], color)
      else px.set(point[0], point[1], color)
      prev = point
    })
  })
  const { rows: outRows, cells } = px.encode()
  const yLabel = `${model.yTitle ? `${model.yTitle} ` : ''}${fmt(scale.lo)}..${fmt(scale.hi)}`
  const xLabel = axisRow(model.xLabels, centers.map((c, i) => Math.max(0, c - Math.floor(Array.from(model.xLabels[i] ?? '').length / 2))), width)
  return {
    kind: 'raster',
    columns: width,
    rows: outRows,
    cells,
    legend: legendOf(model, palette),
    title: model.title,
    alt: modelAlt(model),
    axis: { x: xLabel, y: yLabel, lo: fmt(scale.lo), hi: fmt(scale.hi), title: model.yTitle },
  }
}

const rasterPie = (pie: Pie, columns: number, palette: GraphicPalette): RasterGraphic | null => {
  const rows = Math.min(10, Math.floor(Math.min(columns, MAX_COLUMNS) / 2))
  if (rows < 4) return null
  const size = rows * 2
  const px = new Pixels(size, size)
  const total = pie.slices.reduce((n, s) => n + s.value, 0)
  const bounds: number[] = []
  let acc = 0
  for (const s of pie.slices) {
    acc += s.value / total
    bounds.push(acc * Math.PI * 2)
  }
  const r = size / 2
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - r
      const dy = y + 0.5 - r
      if (dx * dx + dy * dy > r * r) continue
      let angle = Math.atan2(dx, -dy)
      if (angle < 0) angle += Math.PI * 2
      let idx = bounds.findIndex(b => angle < b)
      if (idx < 0) idx = bounds.length - 1
      px.set(x, y, hexNumber(pick(palette, idx)))
    }
  }
  const { rows: outRows, cells } = px.encode()
  const pct = (s: Slice): string => `${((s.value / total) * 100).toFixed(1)}%`
  return {
    kind: 'raster',
    columns: size,
    rows: outRows,
    cells,
    legend: pie.slices.map((s, i) => ({ label: `${s.label} ${pct(s)}`, color: pick(palette, i) })),
    title: pie.title,
    alt: `pie chart${pie.title ? ` "${pie.title}"` : ''}: ${pie.slices.map(s => `${s.label} ${pct(s)}`).join(', ')}`.slice(0, 240),
  }
}

const svgWrap = (w: number, h: number, palette: GraphicPalette, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="system-ui, sans-serif" font-size="11"><rect width="${w}" height="${h}" rx="6" fill="${escapeXml(palette.background)}"/>${body}</svg>`

const svgLegend = (entries: { label: string; color: string }[], x: number, y: number, palette: GraphicPalette, vertical: boolean): string => {
  let out = ''
  let cx = x
  entries.forEach((e, i) => {
    const ly = vertical ? y + i * 18 : y
    out += `<rect x="${cx}" y="${ly - 9}" width="10" height="10" rx="2" fill="${escapeXml(e.color)}"/><text x="${cx + 15}" y="${ly}" fill="${escapeXml(palette.text)}">${escapeXml(e.label)}</text>`
    if (!vertical) cx += 24 + e.label.length * 6.5
  })
  return out
}

const svgXY = (model: Model, palette: GraphicPalette): GraphicResult | null => {
  const scale = scaleOf(model)
  const n = scale.count
  if (n > MAX_POINTS) return null
  const W = 520
  const H = 280
  const left = 52
  const right = 16
  const top = model.title ? 38 : 16
  const bottom = 44
  const pw = W - left - right
  const ph = H - top - bottom
  const yOf = (v: number): number => top + ((scale.hi - v) / (scale.hi - scale.lo)) * ph
  const group = pw / n
  const bars = model.series.filter(s => s.kind === 'bar')
  let body = ''
  if (model.title) body += `<text x="${W / 2}" y="22" text-anchor="middle" font-size="14" font-weight="600" fill="${escapeXml(palette.text)}">${escapeXml(model.title)}</text>`
  for (let t = 0; t <= 4; t++) {
    const v = scale.lo + ((scale.hi - scale.lo) * t) / 4
    const y = yOf(v)
    body += `<line x1="${left}" y1="${y.toFixed(1)}" x2="${W - right}" y2="${y.toFixed(1)}" stroke="${escapeXml(palette.muted)}" stroke-opacity="0.35"/><text x="${left - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${escapeXml(palette.muted)}">${escapeXml(fmt(v))}</text>`
  }
  const base = yOf(Math.max(scale.lo, Math.min(scale.hi, 0)))
  const bw = (group * 0.7) / Math.max(1, bars.length)
  model.series.forEach((s, si) => {
    const color = escapeXml(pick(palette, si))
    if (s.kind === 'bar') {
      const j = bars.indexOf(s)
      s.values.forEach((v, i) => {
        if (!Number.isFinite(v)) return
        const y = yOf(v)
        const x = left + i * group + group * 0.15 + j * bw
        body += `<rect x="${x.toFixed(1)}" y="${Math.min(y, base).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, Math.abs(base - y)).toFixed(1)}" rx="2" fill="${color}"><title>${escapeXml(fmt(v))}</title></rect>`
      })
    } else {
      const pts = s.values.flatMap((v, i) => (Number.isFinite(v) ? [`${(left + i * group + group / 2).toFixed(1)},${yOf(v).toFixed(1)}`] : []))
      body += `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
      for (const p of pts) body += `<circle cx="${p.split(',')[0]}" cy="${p.split(',')[1]}" r="3" fill="${color}"/>`
    }
  })
  const step = Math.max(1, Math.ceil((Math.max(...model.xLabels.map(l => l.length)) * 6.5 + 6) / group))
  model.xLabels.forEach((label, i) => {
    if (i % step === 0 && i < n) body += `<text x="${(left + i * group + group / 2).toFixed(1)}" y="${top + ph + 16}" text-anchor="middle" fill="${escapeXml(palette.muted)}">${escapeXml(label)}</text>`
  })
  if (model.xTitle) body += `<text x="${left + pw / 2}" y="${top + ph + 32}" text-anchor="middle" fill="${escapeXml(palette.muted)}">${escapeXml(model.xTitle)}</text>`
  if (model.yTitle) body += `<text x="12" y="${top + ph / 2}" text-anchor="middle" transform="rotate(-90 12 ${top + ph / 2})" fill="${escapeXml(palette.muted)}">${escapeXml(model.yTitle)}</text>`
  const legend = legendOf(model, palette)
  if (legend.length) body += svgLegend(legend, left, H - 8, palette, false)
  const source = svgWrap(W, H, palette, body)
  return source.length > MAX_SVG ? null : { kind: 'svg', source, width: W, height: H, alt: modelAlt(model) }
}

const svgPie = (pie: Pie, palette: GraphicPalette): GraphicResult | null => {
  const total = pie.slices.reduce((n, s) => n + s.value, 0)
  const W = 460
  const rows = pie.slices.length
  const H = Math.max(220, 60 + rows * 18)
  const cx = 110
  const cy = pie.title ? 130 : 110
  const r = 80
  let body = ''
  if (pie.title) body += `<text x="${W / 2}" y="22" text-anchor="middle" font-size="14" font-weight="600" fill="${escapeXml(palette.text)}">${escapeXml(pie.title)}</text>`
  let angle = -Math.PI / 2
  pie.slices.forEach((s, i) => {
    const sweep = (s.value / total) * Math.PI * 2
    const color = escapeXml(pick(palette, i))
    if (pie.slices.length === 1) body += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`
    else {
      const x0 = cx + r * Math.cos(angle)
      const y0 = cy + r * Math.sin(angle)
      const x1 = cx + r * Math.cos(angle + sweep)
      const y1 = cy + r * Math.sin(angle + sweep)
      body += `<path d="M${cx} ${cy} L${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z" fill="${color}" stroke="${escapeXml(palette.background)}" stroke-width="1.5"/>`
    }
    angle += sweep
  })
  const entries = pie.slices.map((s, i) => ({ label: `${s.label}  ${((s.value / total) * 100).toFixed(1)}% (${fmt(s.value)})`, color: pick(palette, i) }))
  body += svgLegend(entries, 220, (pie.title ? 70 : 50), palette, true)
  const source = svgWrap(W, H, palette, body)
  const alt = `pie chart${pie.title ? ` "${pie.title}"` : ''}: ${pie.slices.map(s => `${s.label} ${((s.value / total) * 100).toFixed(1)}%`).join(', ')}`.slice(0, 240)
  return source.length > MAX_SVG ? null : { kind: 'svg', source, width: W, height: H, alt }
}

export const graphicAxis = (result: GraphicResult): GraphicAxis | null => ('axis' in result ? ((result as RasterGraphic).axis ?? null) : null)

export const isGraphicLang = (lang: string | null): boolean => {
  const l = (lang ?? '').trim().toLowerCase()
  return l === 'mermaid' || l === 'pie' || l === 'xychart' || l === 'chart' || l === 'sparkline'
}

const drawGraphicUncached = (lang: string, source: string, columns: number, surface: GraphicSurface, palette: GraphicPalette): GraphicResult | null => {
  try {
    if (palette.series.length === 0 || columns < 1) return null
    const l = lang.trim().toLowerCase()
    const kind = l === 'mermaid' ? detectKind(source) : l
    const terminal = surface === 'terminal'
    if (kind === 'pie') {
      const pie = parsePie(source)
      if (!pie) return null
      return terminal ? rasterPie(pie, columns, palette) : svgPie(pie, palette)
    }
    if (kind === 'xychart' && /^\s*xychart(-beta)?\s+horizontal\b/im.test(source)) return null
    const model = kind === 'xychart' ? parseXY(source) : kind === 'chart' || kind === 'sparkline' ? parseQuick(kind, source) : null
    if (!model) return null
    return terminal ? rasterXY(model, columns, palette) : svgXY(model, palette)
  } catch {
    return null
  }
}

const graphicCache = lru<GraphicResult | null>()

export const clearGraphicCache = (): void => graphicCache.clear()

export const drawGraphic = (lang: string, source: string, columns: number, surface: GraphicSurface, palette: GraphicPalette): GraphicResult | null => {
  const key = [lang, columns, surface, palette.series.join(','), palette.muted, palette.text, palette.background, source].join('\u0000')
  const hit = graphicCache.get(key)
  if (hit !== undefined) return hit
  const result = drawGraphicUncached(lang, source, columns, surface, palette)
  graphicCache.set(key, result)
  return result
}
