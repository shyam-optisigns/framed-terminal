import { summarizeList } from './text'

export const stripPreamble = (source: string): string =>
  source.replace(/\r/g, '').replace(/^\s*---[\s\S]*?\n---[ \t]*\n/, '').replace(/^(\s*%%[^\n]*\n)+/, '').trim()

export const detectKind = (source: string): string => {
  const first = stripPreamble(source).split(/[\s;]/)[0] ?? ''
  const kind = first.toLowerCase()
  if (kind === 'graph' || kind === 'flowchart' || kind === 'flowchart-elk') return 'flowchart'
  if (kind === 'statediagram' || kind === 'statediagram-v2') return 'state'
  if (kind === 'sequencediagram') return 'sequence'
  if (kind === 'classdiagram' || kind === 'classdiagram-v2') return 'class'
  if (kind === 'erdiagram') return 'er'
  if (kind === 'xychart' || kind === 'xychart-beta') return 'xychart'
  if (/^(packet|sankey|block|radar|treemap)-beta$/.test(kind)) return kind.slice(0, -5)
  return kind
}

const NODE = /^\s*([A-Za-z_][\w-]*)\s*(?:\[\[?"?([^\]"]*)"?\]?\]|\(\(?"?([^)"]*)"?\)?\)|\{\{?"?([^}"]*)"?\}?\})?\s*$/
const ARROWS = /\s*(?:<?-{2,}>?|<?={2,}>?|<?-\.+-?>?|--[ox])\s*(?:\|[^|]*\|)?\s*/

const flowSummary = (source: string): string => {
  const names = new Map<string, string>()
  const edges: string[] = []
  const touch = (seg: string): string | null => {
    const m = NODE.exec(seg)
    if (!m) return null
    const label = m[2] ?? m[3] ?? m[4]
    if (label || !names.has(m[1]!)) names.set(m[1]!, label || m[1]!)
    return m[1]!
  }
  for (const line of source.split('\n').slice(1)) {
    const ids = line
      .replace(/--\s+[^->=.]+\s+-->/g, '-->')
      .split(ARROWS)
      .flatMap(part => part.split('&'))
      .map(touch)
    if (ids.length > 1 && !/^\s*(subgraph|end|style|class|click|linkStyle)\b/.test(line)) {
      const parts = line.split(ARROWS).map(p => p.split('&').map(touch))
      for (let i = 0; i + 1 < parts.length; i++)
        for (const a of parts[i]!) for (const b of parts[i + 1]!) if (a && b) edges.push(`${names.get(a)}→${names.get(b)}`)
    }
  }
  return `flowchart: ${names.size} nodes, ${edges.length} edges${edges.length ? `: ${summarizeList(edges)}` : ''}`
}

export const summarize = (kind: string, source: string): string => {
  const body = stripPreamble(source)
  if (kind === 'flowchart') return flowSummary(body)
  const rest = body.split('\n').slice(1).map(l => l.trim()).filter(Boolean)
  if (kind === 'sequence') {
    const actors = new Set(rest.flatMap(l => /^(?:participant|actor)\s+(\S+)/.exec(l)?.[1] ?? []))
    const messages = rest.filter(l => /-{1,2}>{1,2}|-{1,2}[x)]/.test(l))
    return `sequence diagram: ${actors.size || '?'} participants, ${messages.length} messages: ${summarizeList(messages)}`
  }
  const label = kind === 'er' ? 'entity-relationship diagram' : kind === 'quadrantchart' ? 'quadrant chart' : kind === 'requirementdiagram' ? 'requirement diagram' : `${kind} diagram`
  return `${label}: ${rest.length} statements: ${summarizeList(rest)}`
}
