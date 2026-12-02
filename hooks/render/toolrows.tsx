import type { RenderNode } from 'claude-code'
import { styleOf } from '../contracts'
import type { RenderCtx } from '../contracts'
import { diffStats, unifiedDiff } from '../dev/diff'
import type { Failure } from '../dev/failure'
import { shortPath } from '../dev/places'
import type { Places } from '../dev/places'
import { quietPreview, shellStreams } from '../dev/toolSummary'
import { addRows, diffRows, parseDiff } from './codeView'
import { langOfPath } from './highlight'
import { borderProps, mutedProps, tint } from './style'

export type ToolStyle = 'rail' | 'chat' | 'tree-dim' | 'tree-bold' | 'classic'

const own = (ctx: RenderCtx): boolean => styleOf(ctx).codeHighlight === 'lumen'

export const DIFF_FOLD_LINES = 20
export const DIFF_MAX_LINES = 400
export const SHELL_OUTPUT_LINES = 120

export const WRITE_PREVIEW_LINES = 40

const header = (path: string, right: RenderNode, ctx: RenderCtx): RenderNode => {
  const { Box, Text } = ctx.el
  return (
    <Box flexDirection="row" justifyContent="space-between">
      <Text bold {...tint(ctx, ctx.theme.tokens.path)}>
        {path}
      </Text>
      {right}
    </Box>
  )
}

export const editDiffCard = (path: string, oldText: string, newText: string, ctx: RenderCtx): RenderNode => {
  const { Box, Text, Code } = ctx.el
  const t = ctx.theme.tokens
  const stats = diffStats(oldText, newText)
  const source = unifiedDiff(oldText, newText)
  const right = (
    <Text>
      <Text {...tint(ctx, t.success)}>+{stats.added}</Text>
      <Text> </Text>
      <Text {...tint(ctx, t.danger)}>−{stats.removed}</Text>
    </Text>
  )
  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1} {...borderProps(ctx, t.border)}>
      {header(path, right, ctx)}
      {source === '' ? (
        <Text {...mutedProps(ctx)}>No changes</Text>
      ) : own(ctx) ? (
        <Box flexDirection="column">{diffRows(parseDiff(source.split('\n')), langOfPath(path), ctx)}</Box>
      ) : (
        <Code source={source} format="diff" path={path} />
      )}
    </Box>
  )
}

export const writeCard = (path: string, content: string, ctx: RenderCtx): RenderNode => {
  const { Box, Text, Code } = ctx.el
  const t = ctx.theme.tokens
  const all = content.split('\n')
  if (all.length > 1 && all[all.length - 1] === '') all.pop()
  const shown = all.slice(0, WRITE_PREVIEW_LINES)
  const more = all.length - shown.length
  const right = (
    <Text {...tint(ctx, t.success)}>
      +{all.length} {all.length === 1 ? 'line' : 'lines'}
    </Text>
  )
  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1} {...borderProps(ctx, t.border)}>
      {header(path, right, ctx)}
      {own(ctx) ? (
        <Box flexDirection="column">{diffRows(addRows(shown), langOfPath(path), ctx)}</Box>
      ) : (
        <Code source={shown.join('\n')} path={path} startLine={1} />
      )}
      {more > 0 ? <Text {...mutedProps(ctx)}>+{more} more lines</Text> : null}
    </Box>
  )
}

export const quietRow = (summary: string, ctx: RenderCtx): RenderNode => {
  const { Text } = ctx.el
  return <Text {...mutedProps(ctx)}>✓ {summary}</Text>
}

export type ShellToken = { text: string; role: 'cmd' | 'flag' | 'string' | 'plain' }

const TOKEN = /(\s+)|("(?:[^"\\]|\\.)*"?|'[^']*'?)|(\|\|?|&&?|;)|([^\s"'|&;]+)/g

export const shellTokens = (command: string): ShellToken[] => {
  const out: ShellToken[] = []
  let expectCmd = true
  for (const m of command.matchAll(TOKEN)) {
    const text = m[0]
    if (m[1] !== undefined) out.push({ text, role: 'plain' })
    else if (m[2] !== undefined) {
      out.push({ text, role: 'string' })
      expectCmd = false
    } else if (m[3] !== undefined) {
      out.push({ text, role: 'plain' })
      expectCmd = true
    } else if (expectCmd && !/^[A-Za-z_]\w*=/.test(text)) {
      out.push({ text, role: 'cmd' })
      expectCmd = false
    } else out.push({ text, role: text.startsWith('-') ? 'flag' : 'plain' })
  }
  return out
}

export const quietShellResult = (output: unknown, ctx: RenderCtx): RenderNode | null => {
  const preview = quietPreview(output)
  if (preview === null) return null
  const { Box, Text } = ctx.el
  return (
    <Box flexDirection="row">
      <Text {...mutedProps(ctx)}>{'  ⎿ '}</Text>
      <Box flexDirection="column">
        {preview.lines.length === 0 ? <Text {...mutedProps(ctx)}>(No output)</Text> : preview.lines.map(l => <Text wrap="truncate-end">{l}</Text>)}
        {preview.more > 0 ? <Text {...mutedProps(ctx)}>{`… +${preview.more} lines`}</Text> : null}
      </Box>
    </Box>
  )
}

export const failureRow = (f: Failure, ctx: RenderCtx, toolStyle: ToolStyle = 'chat'): RenderNode => {
  const { Box, Text } = ctx.el
  const chat = toolStyle === 'chat'
  return (
    <Box flexDirection="row" width="100%" justifyContent={chat ? 'flex-end' : 'flex-start'}>
      <Text {...tint(ctx, ctx.theme.tokens.danger)} wrap={f.isRefusal ? 'wrap' : 'truncate-middle'}>
        {`${chat ? '' : toolStyle === 'rail' ? '  │   ' : '  ⎿ '}${f.text}`}
      </Text>
    </Box>
  )
}

const tokenColor = (ctx: RenderCtx, role: ShellToken['role']): { color?: string } => {
  const t = ctx.theme.tokens
  return role === 'cmd' ? tint(ctx, t.accent) : role === 'string' ? tint(ctx, t.success) : role === 'flag' ? tint(ctx, t.muted) : {}
}

export const expandedShell = (command: string, output: unknown, ctx: RenderCtx, tool: string = 'Bash'): RenderNode => {
  const { Box, Text } = ctx.el
  const t = ctx.theme.tokens
  const head = command.replace(/\s+$/, '').split('\n')
  const header = (
    <Box flexDirection="column">
      {head.map((line, i) => (
        <Text>
          {i === 0 ? <Text bold>{`${tool}(`}</Text> : null}
          {shellTokens(line).map(tok => <Text {...tokenColor(ctx, tok.role)}>{tok.text}</Text>)}
          {i === head.length - 1 ? <Text bold>)</Text> : null}
        </Text>
      ))}
    </Box>
  )
  if (output === undefined) return header
  const { stdout, stderr } = shellStreams(output)
  const all = [...stdout.map(text => ({ text, err: false })), ...stderr.map(text => ({ text, err: true }))]
  const shown = all.slice(0, SHELL_OUTPUT_LINES)
  const hidden = all.length - shown.length
  return (
    <Box flexDirection="column">
      {header}
      <Box flexDirection="column" borderStyle="round" paddingX={1} alignSelf="flex-start" {...borderProps(ctx, t.border)}>
        {shown.length === 0 ? <Text {...mutedProps(ctx)}>(No output)</Text> : null}
        {shown.map(l => (l.err ? <Text {...tint(ctx, t.danger)}>{l.text === '' ? ' ' : l.text}</Text> : <Text>{l.text === '' ? ' ' : l.text}</Text>))}
        {hidden > 0 ? <Text {...mutedProps(ctx)}>{`… ${hidden} more lines`}</Text> : null}
      </Box>
    </Box>
  )
}

type Entry = { text: string; header: boolean }

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

const hunkEntries = (patch: unknown): Entry[] | null => {
  if (!Array.isArray(patch)) return null
  const out: Entry[] = []
  for (const raw of patch) {
    const h = rec(raw)
    if (!h || typeof h.oldStart !== 'number' || typeof h.newStart !== 'number' || !Array.isArray(h.lines)) return null
    const oldLines = typeof h.oldLines === 'number' ? h.oldLines : 0
    const newLines = typeof h.newLines === 'number' ? h.newLines : 0
    out.push({ text: `@@ -${h.oldStart},${oldLines} +${h.newStart},${newLines} @@`, header: true })
    for (const l of h.lines) if (typeof l === 'string') out.push({ text: l, header: false })
  }
  return out
}

const createEntries = (content: string): Entry[] => {
  const lines = content.split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return [{ text: `@@ -0,0 +1,${lines.length} @@`, header: true }, ...lines.map(l => ({ text: `+${l}`, header: false }))]
}

const editEntries = (input: unknown): Entry[] | null => {
  const i = rec(input)
  if (!i) return null
  const edits: unknown[] = Array.isArray(i.edits) ? i.edits : typeof i.old_string === 'string' ? [i] : []
  const out: Entry[] = []
  for (const raw of edits) {
    const e = rec(raw)
    if (!e || typeof e.old_string !== 'string' || typeof e.new_string !== 'string') continue
    for (const line of unifiedDiff(e.old_string, e.new_string).split('\n')) if (line !== '') out.push({ text: line, header: line.startsWith('@@') })
  }
  return out.length > 0 ? out : null
}

const entriesOf = (output: unknown, input: unknown): Entry[] | null => {
  const o = rec(output)
  const fromPatch = o ? hunkEntries(o.structuredPatch) : null
  if (fromPatch !== null && fromPatch.length > 0) return fromPatch
  if (o && o.type === 'create' && typeof o.content === 'string') return createEntries(o.content)
  return editEntries(input)
}

export const resultDiffCard = (
  path: string,
  output: unknown,
  ctx: RenderCtx,
  places: Places,
  expanded: boolean,
  onToggle: () => void,
  input?: unknown,
): RenderNode | null => {
  const entries = entriesOf(output, input)
  if (entries === null) return null
  const { Box, Text, Code, Button } = ctx.el
  const t = ctx.theme.tokens
  const body = entries.filter(e => !e.header)
  const added = body.filter(e => e.text.startsWith('+')).length
  const removed = body.filter(e => e.text.startsWith('-')).length
  const limit = expanded ? DIFF_MAX_LINES : DIFF_FOLD_LINES
  const shown: Entry[] = []
  let count = 0
  for (const e of entries) {
    if (!e.header && count >= limit) break
    if (e.header && count >= limit) break
    shown.push(e)
    if (!e.header) count++
  }
  while (shown.length > 0 && shown[shown.length - 1]!.header) shown.pop()
  const hidden = body.length - count
  const foldable = body.length > DIFF_FOLD_LINES
  const stat = (n: number, mark: string, rgb: string): RenderNode => <Text {...(n === 0 ? mutedProps(ctx) : tint(ctx, rgb))}>{`${mark}${n}`}</Text>
  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1} {...borderProps(ctx, t.border)}>
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold {...tint(ctx, t.path)}>{shortPath(path, places)}</Text>
        <Text>
          {stat(added, '+', t.success)}
          <Text> </Text>
          {stat(removed, '−', t.danger)}
        </Text>
      </Box>
      {own(ctx) ? (
        <Box flexDirection="column">{diffRows(parseDiff(shown.map(e => e.text)), langOfPath(path), ctx)}</Box>
      ) : (
        <Code source={shown.map(e => e.text).join('\n')} format="diff" path={path} />
      )}
      {expanded && hidden > 0 ? <Text {...mutedProps(ctx)}>{`… ${hidden} more lines`}</Text> : null}
      {foldable && !expanded ? <Button key={`${ctx.messageId}:diff`} dimColor label={`+${hidden} more lines`} onPress={onToggle} /> : null}
      {foldable && expanded ? <Button key={`${ctx.messageId}:diff`} dimColor label="show less" onPress={onToggle} /> : null}
    </Box>
  )
}
