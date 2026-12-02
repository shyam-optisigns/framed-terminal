import type { DiagramResult } from '../contracts'
import { asciify } from './ascii'
import { lru } from './cache'
import { drawGantt } from './gantt'
import { drawGitGraph } from './gitgraph'
import { drawMermaid } from './mermaid'
import { drawHorizontalXY, isHorizontalXY } from './hxy'
import { drawJourney } from './journey'
import { drawKanban } from './kanban'
import { drawPacket } from './packet'
import { drawQuadrant } from './quadrant'
import { drawSankey } from './sankey'
import { drawBlocks, drawRadar, drawRequirement, drawTreemap } from './structure'
import { detectKind } from './meta'
import { drawMindmap } from './mindmap'
import { drawPie } from './pie'
import { drawQuick } from './quick'
import { drawTimeline } from './timeline'
import { fail } from './text'

export { bar, brailleLine, hbar, sparkline } from './charts'
export { drawMermaid } from './mermaid'
export { clearGraphicCache, drawGraphic, graphicAxis, isGraphicLang } from './graphic'
export { asciify } from './ascii'
export type { GraphicAxis, GraphicPalette, GraphicSurface } from './graphic'

type Drawer = (source: string, columns: number) => DiagramResult

const NATIVE: Record<string, Drawer> = {
  pie: drawPie,
  gantt: drawGantt,
  timeline: drawTimeline,
  mindmap: drawMindmap,
  gitgraph: drawGitGraph,
  quadrantchart: drawQuadrant,
  journey: drawJourney,
  kanban: drawKanban,
  packet: drawPacket,
  sankey: drawSankey,
  requirementdiagram: drawRequirement,
  block: drawBlocks,
  radar: drawRadar,
  treemap: drawTreemap,
}

const normalize = (kind: string): string => (/^(packet|sankey|block|radar|treemap)-beta$/.test(kind) ? kind.slice(0, -5) : kind)

export const MAX_LINES = 80

const cache = lru<DiagramResult>()

export const clearDiagramCache = (): void => cache.clear()

const compute = (lang: string, source: string, columns: number): DiagramResult => {
  const l = lang.trim().toLowerCase()
  try {
    if (l === 'chart' || l === 'sparkline') return drawQuick(l, source, columns)
    const kind = normalize(l === 'mermaid' ? detectKind(source) : l)
    const native = kind === 'xychart' && isHorizontalXY(source) ? drawHorizontalXY : NATIVE[kind]
    const result = native ? native(source, columns) : l === 'mermaid' ? drawMermaid(source, columns) : fail(l, `unsupported diagram language: ${lang}`)
    if (result.ok && result.lines.length > MAX_LINES) return fail(result.kind, `too tall: ${result.lines.length} lines (max ${MAX_LINES})`)
    return result
  } catch (e) {
    return fail(l, `could not draw diagram: ${e instanceof Error ? e.message : String(e)}`)
  }
}

export const drawDiagram = (lang: string, source: string, columns: number, ascii = false): DiagramResult => {
  const key = `${ascii ? 'a' : 'u'}\u0000${lang}\u0000${columns}\u0000${source}`
  const hit = cache.get(key)
  if (hit) return hit
  const base = compute(lang, source, columns)
  const result = ascii && base.ok ? { ...base, lines: asciify(base.lines) } : base
  cache.set(key, result)
  return result
}
