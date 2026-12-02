import type { RenderNode } from 'claude-code'
import { styleOf, type RenderCtx } from '../contracts'
import { jsonTree, type JsonTreeLine } from '../dev/jsonTree'
import { mutedProps, tint } from './style'

export const JSON_FOLD_OVER = 12
export const JSON_MAX_CHARS = 2_000_000
export const JSON_MAX_LINES = 320

export const parseJsonContainer = (text: string): Record<string, unknown> | unknown[] | null => {
  const t = text.trim()
  if (t.length < 2 || t.length > JSON_MAX_CHARS) return null
  const a = t[0]
  const z = t[t.length - 1]
  if (!((a === '{' && z === '}') || (a === '[' && z === ']'))) return null
  try {
    const v: unknown = JSON.parse(t)
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown> | unknown[]) : null
  } catch {
    return null
  }
}

const resolve = (value: unknown, path: string): unknown => {
  if (path === '') return value
  if (Array.isArray(value)) {
    const m = /^\[(\d+)\](?:\.(.*)|(\[.*))?$/.exec(path)
    if (!m) return undefined
    return resolve(value[Number(m[1])], m[2] ?? m[3] ?? '')
  }
  if (typeof value === 'object' && value !== null) {
    const rec = value as Record<string, unknown>
    for (const key of Object.keys(rec)) {
      if (path === key) return rec[key]
      if (path.startsWith(key + '.')) {
        const r = resolve(rec[key], path.slice(key.length + 1))
        if (r !== undefined) return r
      }
      if (path.startsWith(key + '[')) {
        const r = resolve(rec[key], path.slice(key.length))
        if (r !== undefined) return r
      }
    }
  }
  return undefined
}

type Row = { text: string; fold?: string }

const childPrefix = (text: string): string => {
  const m = /^((?:[ │]{3})*)(├─|└─) /.exec(text)
  if (!m) return ''
  return m[1]! + (m[2] === '└─' ? '   ' : '│  ')
}

const isMore = (l: JsonTreeLine): boolean => /└─ … \d+ more$/.test(l.text)

const collect = (value: unknown, expanded: ReadonlySet<string>, keyBase: string, columns: number): Row[] => {
  const rows: Row[] = []
  const emit = (v: unknown, prefix: string, trail: string): void => {
    if (rows.length >= JSON_MAX_LINES) return
    const lines = jsonTree(v, { maxDepth: 2, maxItems: 40, columns: Math.max(20, columns - prefix.length) })
    for (const line of lines) {
      if (rows.length >= JSON_MAX_LINES) return
      const fold = line.collapsedKey && !isMore(line) ? `${trail}#${line.collapsedKey}` : undefined
      rows.push({ text: prefix + line.text, ...(fold ? { fold } : {}) })
      if (fold && expanded.has(`${keyBase}:${fold}`)) {
        const sub = resolve(v, line.collapsedKey!)
        if (sub !== undefined && typeof sub === 'object' && sub !== null) emit(sub, prefix + childPrefix(line.text), fold)
      }
    }
  }
  emit(value, '', '')
  return rows
}

export const renderJsonTree = (text: string, value: Record<string, unknown> | unknown[], ctx: RenderCtx, keyBase: string, label: string): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const buttons = styleOf(ctx).copyButtons
  const expanded = new Set<string>()
  for (const k of ctx.folded) if (k.startsWith(keyBase + ':')) expanded.add(k)
  const rows = collect(value, expanded, keyBase, ctx.columns - 2)
  const raw = text.trim()
  const top = Array.isArray(value) ? `[${value.length}]` : `{${Object.keys(value).length}}`
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" justifyContent="space-between">
        <Text>
          <Text bold {...tint(ctx, ctx.theme.tokens.accent)}>
            {label}
          </Text>
          <Text {...mutedProps(ctx)}>
            {' · '}
            {top}
          </Text>
        </Text>
        {buttons ? <Button key={`${keyBase}:copy`} dimColor label="⧉ copy" onPress={() => ctx.onCopy(raw)} /> : null}
      </Box>
      <Box flexDirection="column" paddingLeft={2}>
        {rows.map(row =>
          row.fold ? (
            <Button key={`${keyBase}:${row.fold}`} dimColor={!expanded.has(`${keyBase}:${row.fold}`)} label={row.text} onPress={() => ctx.onToggleFold(`${keyBase}:${row.fold}`)} />
          ) : (
            <Text>{row.text}</Text>
          ),
        )}
        {rows.length >= JSON_MAX_LINES ? <Text {...mutedProps(ctx)}>… tree truncated · ⧉ copy has the full JSON</Text> : null}
      </Box>
    </Box>
  )
}

export const jsonOutputCard = (text: string, ctx: RenderCtx, keyHint = 'out'): RenderNode | null => {
  const value = parseJsonContainer(text)
  if (!value) return null
  return renderJsonTree(text, value, ctx, `${ctx.messageId}:json:${keyHint}`, 'json')
}

export const jsonForFence = (text: string, lineCount: number): Record<string, unknown> | unknown[] | null =>
  lineCount > JSON_FOLD_OVER ? parseJsonContainer(text) : null
