export type Msg = {
  role: 'user' | 'assistant'
  text: string
  toolUses: { tool?: string; name?: string; input?: unknown; text?: string; isError?: boolean }[]
  toolResults?: unknown[]
}

export type HitKind = 'prompt' | 'reply' | 'code' | 'tool'

export type Hit = {
  turn: number
  messageIndex: number
  role: 'user' | 'assistant'
  snippet: string
  matchStart: number
  matchEnd: number
  kind: HitKind
}

export type Bookmark = { id: string; turn: number; messageIndex: number; label: string; createdAt: number }

type Matcher = { test: (hay: string) => { start: number; end: number; score: number } | null }

const SNIPPET = 80

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const buildMatcher = (query: string): Matcher | null => {
  const q = query.trim()
  if (q.length === 0) return null
  const rx = /^\/(.+)\/([a-z]*)$/.exec(q)
  if (rx) {
    try {
      const flags = (rx[2] ?? '').replace(/[gy]/g, '')
      const re = new RegExp(rx[1] ?? '', flags.includes('i') ? flags : `${flags}i`)
      return {
        test: hay => {
          const m = re.exec(hay)
          if (!m || m[0].length === 0) return null
          return { start: m.index, end: m.index + m[0].length, score: 2 }
        },
      }
    } catch {
      return buildLiteral(q)
    }
  }
  return buildLiteral(q)
}

const buildLiteral = (q: string): Matcher | null => {
  const terms: { text: string; quoted: boolean }[] = []
  const re = /"([^"]+)"|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(q)) !== null) {
    const quoted = m[1] !== undefined
    const text = (m[1] ?? m[2] ?? '').toLowerCase().replace(/"/g, '')
    if (text.length > 0) terms.push({ text, quoted })
  }
  if (terms.length === 0) return null
  const whole = q.replace(/"/g, '').trim().toLowerCase()
  const hasQuoted = terms.some(t => t.quoted)
  return {
    test: hay => {
      const low = hay.toLowerCase()
      let first = -1
      let firstLen = 0
      for (const term of terms) {
        const at = low.indexOf(term.text)
        if (at < 0) return null
        if (first < 0 || at < first) {
          first = at
          firstLen = term.text.length
        }
      }
      const wholeAt = terms.length > 1 ? low.indexOf(whole) : -1
      if (wholeAt >= 0) return { start: wholeAt, end: wholeAt + whole.length, score: 3 }
      if (hasQuoted) {
        const quoted = terms.find(t => t.quoted)
        const at = quoted ? low.indexOf(quoted.text) : -1
        if (quoted && at >= 0) return { start: at, end: at + quoted.text.length, score: 2 }
      }
      return { start: first, end: first + firstLen, score: terms.length === 1 ? 3 : 1 }
    },
  }
}

const flat = (s: string): string => s.replace(/\s/g, ' ')

const makeSnippet = (text: string, start: number, end: number): { snippet: string; matchStart: number; matchEnd: number } => {
  const len = Math.max(1, end - start)
  let from = 0
  let to = text.length
  if (text.length > SNIPPET) {
    const room = Math.max(0, SNIPPET - Math.min(len, SNIPPET))
    from = Math.max(0, start - Math.floor(room / 2))
    to = Math.min(text.length, from + SNIPPET)
    from = Math.max(0, to - SNIPPET)
  }
  const head = from > 0 ? '…' : ''
  const tail = to < text.length ? '…' : ''
  const matchStart = head.length + (start - from)
  const matchEnd = head.length + Math.min(end, to) - from
  return { snippet: head + flat(text.slice(from, to)) + tail, matchStart, matchEnd }
}

const inFence = (text: string, at: number): boolean => {
  const before = text.slice(0, at)
  const fences = before.match(/^[ \t]*(```|~~~)/gm)
  return (fences?.length ?? 0) % 2 === 1
}

const toolHay = (u: Msg['toolUses'][number]): string => {
  let input = ''
  if (typeof u.input === 'string') input = u.input
  else if (u.input !== undefined && u.input !== null) {
    try {
      input = JSON.stringify(u.input)
    } catch {
      input = ''
    }
  }
  return `${u.tool ?? u.name ?? 'tool'} ${input} ${u.text ?? ''}`.trim()
}

export const turnIndexes = (messages: readonly Msg[]): number[] => {
  let turn = 0
  return messages.map(m => {
    if (m.role === 'user' && m.text.trim().length > 0 && !(m.toolResults && m.toolResults.length > 0)) turn += 1
    return turn
  })
}

export const searchTranscript = (messages: readonly Msg[], query: string, opts: { limit?: number } = {}): Hit[] => {
  const matcher = buildMatcher(query)
  if (!matcher) return []
  const limit = opts.limit ?? 50
  const turns = turnIndexes(messages)
  const scored: { hit: Hit; score: number }[] = []
  messages.forEach((msg, messageIndex) => {
    const turn = turns[messageIndex] ?? 0
    const found = msg.text.length > 0 ? matcher.test(msg.text) : null
    if (found) {
      const kind: HitKind = msg.role === 'user' ? 'prompt' : inFence(msg.text, found.start) ? 'code' : 'reply'
      scored.push({ hit: { turn, messageIndex, role: msg.role, kind, ...makeSnippet(msg.text, found.start, found.end) }, score: found.score })
    }
    for (const use of msg.toolUses) {
      const hay = toolHay(use)
      const f = matcher.test(hay)
      if (f) scored.push({ hit: { turn, messageIndex, role: msg.role, kind: 'tool', ...makeSnippet(hay, f.start, f.end) }, score: f.score })
    }
  })
  scored.sort((a, b) => b.score - a.score || b.hit.turn - a.hit.turn || b.hit.messageIndex - a.hit.messageIndex)
  return scored.slice(0, limit).map(s => s.hit)
}

export const bookmarkLabel = (text: string): string => {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length <= 40 ? one : `${one.slice(0, 39).trimEnd()}…`
}

export const toggleBookmark = (
  list: readonly Bookmark[],
  hit: { turn: number; messageIndex: number; snippet?: string; label?: string },
  now: number,
): Bookmark[] => {
  const id = `bm-${hit.turn}-${hit.messageIndex}`
  if (list.some(b => b.id === id)) return list.filter(b => b.id !== id)
  const label = bookmarkLabel(hit.label ?? hit.snippet ?? `turn ${hit.turn}`)
  return [...list, { id, turn: hit.turn, messageIndex: hit.messageIndex, label: label || `turn ${hit.turn}`, createdAt: now }]
}

export const isBookmarked = (list: readonly Bookmark[], hit: { turn: number; messageIndex: number }): boolean =>
  list.some(b => b.id === `bm-${hit.turn}-${hit.messageIndex}`)

export const removeBookmark = (list: readonly Bookmark[], id: string): Bookmark[] => list.filter(b => b.id !== id)
