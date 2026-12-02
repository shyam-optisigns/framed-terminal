import type { EngineInterface, RenderNode } from 'claude-code'
import type { RepoRefs } from './render/refs'

export type Rgb = string

export type ThemeTokens = {
  background: Rgb
  accent: Rgb
  text: Rgb
  muted: Rgb
  heading: Rgb
  tableHeader: Rgb
  border: Rgb
  number: Rgb
  path: Rgb
  link: Rgb
  inlineCode: Rgb
  success: Rgb
  warning: Rgb
  danger: Rgb
  info: Rgb
  tip: Rgb
  important: Rgb
  series: readonly Rgb[]
}

export type Theme = {
  name: string
  isDark: boolean
  isMono: boolean
  tokens: ThemeTokens
}

export type Inline =
  | { type: 'text'; value: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'emphasis'; children: Inline[] }
  | { type: 'delete'; children: Inline[] }
  | { type: 'code'; value: string }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'image'; src: string; alt: string }
  | { type: 'break' }
  | { type: 'footnoteRef'; label: string }
  | { type: 'html'; value: string }

export type AlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution'

export type Align = 'left' | 'center' | 'right' | null

export type ListItem = { checked: boolean | null; children: Block[] }

export type Block =
  | { type: 'heading'; depth: 1 | 2 | 3 | 4 | 5 | 6; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'code'; lang: string | null; meta: string | null; value: string; isOpen: boolean }
  | { type: 'quote'; children: Block[] }
  | { type: 'alert'; kind: AlertKind; children: Block[] }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { type: 'table'; align: Align[]; header: Inline[][]; rows: Inline[][][] }
  | { type: 'rule' }
  | { type: 'details'; summary: string; children: Block[] }
  | { type: 'math'; value: string }
  | { type: 'html'; value: string }
  | { type: 'footnotes'; items: { label: string; children: Block[] }[] }

export type Elements = ReturnType<EngineInterface['ui']['resolve']>

export type RenderCtx = {
  el: Elements
  theme: Theme
  columns: number
  surface: 'terminal' | 'desktop' | 'vscode' | 'mobile'
  messageId: string
  isStreaming: boolean
  folded: ReadonlySet<string>
  onToggleFold: (key: string) => void
  onCopy: (text: string) => void
  drawDiagram: (lang: string, source: string, columns: number) => DiagramResult
  drawGraphic?: (lang: string, source: string, columns: number) => GraphicResult | null
  isLinear?: boolean
  style?: RenderStyle
  refs?: RepoRefs
}

export type RenderStyle = {
  headingStyle: 'label' | 'banner' | 'bold' | 'underline' | 'uppercase'
  tableStyle: 'fill' | 'box' | 'rules' | 'grid' | 'minimal'
  taskStyle: 'checks' | 'ticks' | 'box' | 'progress'
  highlightNumbers: boolean
  highlightPaths: boolean
  copyButtons: boolean
  mermaid: boolean
  mermaidAscii: boolean
  codeHighlight: 'lumen' | 'engine'
}

export const DEFAULT_STYLE: RenderStyle = {
  headingStyle: 'label',
  tableStyle: 'box',
  taskStyle: 'checks',
  highlightNumbers: true,
  highlightPaths: true,
  copyButtons: true,
  mermaid: true,
  mermaidAscii: false,
  codeHighlight: 'lumen',
}

export const styleOf = (ctx: { style?: RenderStyle }): RenderStyle => ctx.style ?? DEFAULT_STYLE

export type Render<T> = (node: T, ctx: RenderCtx) => RenderNode

export type DiagramResult =
  | { ok: true; kind: string; lines: string[]; colors: (Rgb | null)[][] | null; alt: string }
  | { ok: false; kind: string; reason: string }

export type GraphicResult =
  | { kind: 'raster'; columns: number; rows: number; cells: string; legend: { label: string; color: Rgb }[]; title: string | null; alt: string }
  | { kind: 'svg'; source: string; width: number; height: number; alt: string }
