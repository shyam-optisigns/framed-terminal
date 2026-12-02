import type { ElementConstructor, InputProps, RenderNode } from 'claude-code'

import type { RenderCtx } from '../contracts'
import type { Bookmark, Hit } from '../dev'
import { mutedProps, tint } from './style'

export type SearchState = { query: string; hits: Hit[]; bookmarks: Bookmark[] }

export type SearchActions = {
  onQuery: (q: string) => void
  onCopy: (hit: Hit) => void
  onBookmark: (hit: Hit) => void
  onRemoveBookmark: (id: string) => void
}

const KIND_LABEL: Record<Hit['kind'], string> = { prompt: 'you', reply: 'claude', code: 'code', tool: 'tool' }

export const searchPane = (state: SearchState, ctx: RenderCtx, actions: SearchActions, room: number): RenderNode => {
  const { Box, Text, Button } = ctx.el
  const Input = (ctx.el as unknown as { Input?: ElementConstructor<InputProps> }).Input
  const t = ctx.theme.tokens
  const marked = new Set(state.bookmarks.map(b => `${b.turn}:${b.messageIndex}`))
  const bookmarkRoom = state.bookmarks.length > 0 ? Math.min(state.bookmarks.length, Math.max(2, Math.floor(room / 4))) : 0
  const hitRoom = Math.max(1, room - 3 - (bookmarkRoom > 0 ? bookmarkRoom + 2 : 0))
  const shown = state.hits.slice(0, hitRoom)
  const width = Math.max(10, ctx.columns - 24)
  const accent = ctx.theme.isMono ? {} : { color: t.accent }

  const snippetRow = (hit: Hit) => {
    const s = Math.min(hit.matchStart, hit.snippet.length)
    const e = Math.min(Math.max(hit.matchEnd, s), hit.snippet.length)
    return (
      <Text wrap="truncate-end">
        {hit.snippet.slice(0, s)}
        <Text bold {...accent}>{hit.snippet.slice(s, e)}</Text>
        {hit.snippet.slice(e)}
      </Text>
    )
  }

  return (
    <Box flexDirection="column">
      {Input ? (
        <Input
          key="lumen-search"
          placeholder="search this session…"
          value={state.query}
          submitLabel="search"
          onSubmit={(value: string) => actions.onQuery(value)}
        />
      ) : (
        <Text {...mutedProps(ctx)}>search is unavailable on this surface</Text>
      )}
      {state.query.trim().length > 0 ? (
        <Text {...mutedProps(ctx)}>{state.hits.length} result{state.hits.length === 1 ? '' : 's'}{state.hits.length > shown.length ? ` (showing ${shown.length})` : ''}</Text>
      ) : ''}
      {shown.map(hit => {
        const on = marked.has(`${hit.turn}:${hit.messageIndex}`)
        return (
          <Box flexDirection="row" columnGap={1}>
            <Text {...tint(ctx, t.number)}>#{hit.turn}</Text>
            <Text {...mutedProps(ctx)}>{KIND_LABEL[hit.kind]}</Text>
            <Box flexShrink={1} width={width}>{snippetRow(hit)}</Box>
            <Button key={`search-copy-${hit.messageIndex}-${hit.matchStart}`} plain dimColor label="⧉" onPress={() => actions.onCopy(hit)} />
            <Button key={`search-star-${hit.turn}-${hit.messageIndex}-${hit.kind}`} plain label={on ? '◆' : '◇'} onPress={() => actions.onBookmark(hit)} />
          </Box>
        )
      })}
      {bookmarkRoom > 0 ? (
        <Box flexDirection="column">
          <Text bold {...tint(ctx, t.heading)}>Bookmarks ({state.bookmarks.length})</Text>
          {state.bookmarks.slice(-bookmarkRoom).map(b => (
            <Box flexDirection="row" columnGap={1}>
              <Text {...tint(ctx, t.number)}>#{b.turn}</Text>
              <Text wrap="truncate-end">{b.label}</Text>
              <Button key={`bookmark-remove-${b.id}`} plain dimColor label="✕" onPress={() => actions.onRemoveBookmark(b.id)} />
            </Box>
          ))}
        </Box>
      ) : ''}
    </Box>
  )
}
