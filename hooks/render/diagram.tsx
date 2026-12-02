import type { RenderNode } from 'claude-code'
import { type Block, type DiagramResult, type Elements, type GraphicResult, type RenderCtx, styleOf } from '../contracts'
import { asciify } from '../diagram/ascii'
import { graphicAxis } from '../diagram/graphic'
import { fillOf, mutedProps, resolveColorToken, tint } from './style'
import { strWidth } from './width'

type CodeBlock = Extract<Block, { type: 'code' }>

const DIAGRAM_LANGS = new Set([
  'mermaid',
  'flowchart',
  'sequence',
  'sequencediagram',
  'gantt',
  'pie',
  'chart',
  'xychart',
  'er',
  'erdiagram',
  'statediagram',
  'classdiagram',
  'journey',
  'timeline',
  'mindmap',
  'gitgraph',
  'sparkline',
  'quadrantchart',
  'kanban',
  'packet',
  'packet-beta',
  'sankey',
  'sankey-beta',
  'requirementdiagram',
  'block',
  'block-beta',
  'radar',
  'radar-beta',
  'treemap',
  'treemap-beta',
])

export const isDiagramLang = (lang: string | null): boolean => lang !== null && DIAGRAM_LANGS.has(lang.toLowerCase())

export const safeDraw = (ctx: RenderCtx, lang: string, source: string): DiagramResult => {
  try {
    return ctx.drawDiagram(lang, source, ctx.columns)
  } catch (error) {
    return { ok: false, kind: lang, reason: error instanceof Error ? error.message : 'draw failed' }
  }
}

export const diagramWidth = (result: DiagramResult): number => {
  if (!result.ok) return 0
  let w = 0
  for (const line of result.lines) w = Math.max(w, strWidth(line))
  return w
}

const colorRuns = (line: string, row: readonly (string | null)[] | undefined, ctx: RenderCtx): { t: string; color: string | undefined }[] => {
  const runs: { t: string; color: string | undefined }[] = []
  let i = 0
  for (const ch of line) {
    const color = row ? resolveColorToken(ctx, row[i]) : undefined
    i++
    const last = runs[runs.length - 1]
    if (last && last.color === color) last.t += ch
    else runs.push({ t: ch, color })
  }
  return runs
}

const KIND_TITLES: Record<string, string> = {
  pie: 'Pie chart', gantt: 'Gantt chart', xychart: 'Chart', 'xychart-beta': 'Chart', timeline: 'Timeline', mindmap: 'Mind map', gitgraph: 'Git graph',
  graph: 'Flowchart', flowchart: 'Flowchart', sequencediagram: 'Sequence diagram', statediagram: 'State diagram', 'statediagram-v2': 'State diagram',
  classdiagram: 'Class diagram', erdiagram: 'ER diagram', chart: 'Chart', sparkline: 'Sparkline',
  quadrantchart: 'Quadrant chart', journey: 'User journey', kanban: 'Kanban board', packet: 'Packet', 'packet-beta': 'Packet', sankey: 'Sankey', 'sankey-beta': 'Sankey',
  requirementdiagram: 'Requirements', block: 'Blocks', 'block-beta': 'Blocks', radar: 'Radar', 'radar-beta': 'Radar', treemap: 'Treemap', 'treemap-beta': 'Treemap',
}

export const kindTitle = (node: CodeBlock): string => {
  const first = (node.value.trim().split(/\s+/)[0] ?? '').toLowerCase()
  return KIND_TITLES[first] ?? KIND_TITLES[(node.lang ?? '').toLowerCase()] ?? 'Diagram'
}

const buttons = (ctx: RenderCtx, key: string, source: string, art: string): RenderNode => {
  const { Box, Button } = ctx.el
  if (!styleOf(ctx).copyButtons) return ''
  return (
    <Box flexDirection="row" columnGap={1}>
      <Button key={`${key}:source`} dimColor label="⧉ source" onPress={() => ctx.onCopy(source)} />
      <Button key={`${key}:art`} dimColor label="⧉ art" onPress={() => ctx.onCopy(art)} />
    </Box>
  )
}

const safeGraphic = (ctx: RenderCtx, lang: string, source: string): GraphicResult | null => {
  if (ctx.isLinear || !ctx.drawGraphic) return null
  try {
    return ctx.drawGraphic(lang, source, ctx.columns)
  } catch {
    return null
  }
}

const renderGraphic = (result: GraphicResult, node: CodeBlock, ctx: RenderCtx, path: string, key: string): RenderNode | null => {
  const copy = (Button: Elements['Button']) => !styleOf(ctx).copyButtons ? '' : (
    <Button key={`${key}:source`} dimColor label="⧉ source" onPress={() => ctx.onCopy(node.value)} />
  )
  if (result.kind === 'raster' && ctx.surface === 'terminal') {
    const { Box, Text, Button, Raster } = ctx.el as Extract<Elements, { Raster: unknown }>
    const axis = graphicAxis(result)
    const hi = axis?.hi ?? ''
    const lo = axis?.lo ?? ''
    const gutter = axis?.hi !== undefined ? Math.max(Array.from(hi).length, Array.from(lo).length) + 1 : 0
    const ticks = Array.from({ length: result.rows }, (_, r) => (r === 0 ? hi : r === result.rows - 1 ? lo : '').padStart(gutter - 1, ' ') + (gutter ? ' ' : ''))
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={2}>
          <Text bold {...tint(ctx, ctx.theme.tokens.heading)}>{result.title ?? kindTitle(node)}</Text>
          {copy(Button)}
        </Box>
        {axis?.title ? <Text {...mutedProps(ctx)}>{axis.title}</Text> : null}
        <Box flexDirection="row">
          {gutter ? <Text {...mutedProps(ctx)}>{ticks.join('\n')}</Text> : null}
          <Raster key={`${ctx.messageId}:raster:${path}`} columns={result.columns} rows={result.rows} cells={result.cells} />
        </Box>
        {axis?.x ? <Text {...mutedProps(ctx)} wrap="truncate-end">{' '.repeat(gutter)}{axis.x}</Text> : null}
        {result.legend.length ? (
          <Box flexDirection="row" columnGap={2} flexWrap="wrap">
            {result.legend.map(entry => (
              <Text>
                <Text {...tint(ctx, entry.color)}>■</Text> {entry.label}
              </Text>
            ))}
          </Box>
        ) : null}
      </Box>
    )
  }
  if (result.kind === 'svg' && ctx.surface !== 'terminal') {
    const { Box, Button, Svg } = ctx.el as Extract<Elements, { Svg: unknown }>
    return (
      <Box flexDirection="column">
        <Svg source={result.source} alt={result.alt} width={result.width} height={result.height} />
        {copy(Button)}
      </Box>
    )
  }
  return null
}

export const renderDiagram = (node: CodeBlock, ctx: RenderCtx, path: string, drawn?: DiagramResult): RenderNode => {
  const { Box, Text, Code } = ctx.el
  const lang = node.lang ?? 'mermaid'
  const key = `${ctx.messageId}:diagram:${path}`
  const plain = !styleOf(ctx).mermaid && lang.toLowerCase() !== 'chart' && lang.toLowerCase() !== 'sparkline'
  if (node.isOpen || plain) return <Code language={lang} source={node.value} />
  const graphic = safeGraphic(ctx, lang, node.value)
  const graphicNode = graphic ? renderGraphic(graphic, node, ctx, path, key) : null
  if (graphicNode) return graphicNode
  const drawnResult = drawn ?? safeDraw(ctx, lang, node.value)
  const result = styleOf(ctx).mermaidAscii && drawnResult.ok ? { ...drawnResult, lines: asciify(drawnResult.lines) } : drawnResult
  if (!result.ok) {
    return (
      <Box flexDirection="column">
        <Text {...mutedProps(ctx)}>diagram not drawn: {result.reason}</Text>
        <Code language={lang} source={node.value} />
      </Box>
    )
  }
  const title = /^\s*title\s+["']?(.+?)["']?\s*$/m.exec(node.value)?.[1]?.trim()
  const lifted = title !== undefined && result.lines[0]?.trim() === title
  const lines = lifted ? result.lines.slice(1) : result.lines
  const grid = result.colors && lifted ? result.colors.slice(1) : result.colors
  const tk = ctx.theme.tokens
  const ROUND: Record<string, string> = { '┌': '╭', '┐': '╮', '└': '╰', '┘': '╯' }
  const isLine = (ch: string): boolean => /[\u2500-\u257f\u2190-\u21ff\u25b2-\u25c4►◄▲▼]/.test(ch)
  const neutral = (line: string, row: readonly (string | null)[] | undefined): RenderNode[] => {
    const runs: { t: string; c: string | undefined }[] = []
    let i = 0
    for (const raw of line) {
      const ch = ROUND[raw] ?? raw
      const inNode = row ? row[i] != null : false
      i++
      const c = ch === ' ' ? undefined : isLine(ch) ? tk.muted : inNode ? tk.text : tk.muted
      const last = runs[runs.length - 1]
      if (last && last.c === c) last.t += ch
      else runs.push({ t: ch, c })
    }
    return runs.map(r => (r.c && !ctx.theme.isMono ? <Text color={r.c}>{r.t}</Text> : r.t))
  }
  void buttons
  void colorRuns
  return (
    <Box flexDirection="column" paddingX={1} paddingY={0} {...fillOf(ctx, 0.05)}>
      {lifted ? <Text bold {...tint(ctx, tk.heading)}>{title}</Text> : null}
      <Box flexDirection="column">
        {lines.map((line, r) => (
          <Text wrap="truncate-end">{neutral(line, grid?.[r])}</Text>
        ))}
      </Box>
    </Box>
  )
}
