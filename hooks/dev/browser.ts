export type BrowserCategory = 'click' | 'typed' | 'screenshot' | 'navigate' | 'script' | 'read' | 'scroll' | 'other'

export type BrowserCallLike = { tool: string; input?: unknown; isErrored?: boolean }

const PREFIX = /^mcp__(?:claude-in-chrome|plugin_playwright_playwright|playwright)__(.+)$/

export const browserName = (tool: string): string | null => PREFIX.exec(tool)?.[1] ?? null

export const isBrowserTool = (tool: string): boolean => PREFIX.test(tool)

const rec = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

const str = (input: unknown, ...keys: string[]): string | undefined => {
  const r = rec(input)
  for (const k of keys) {
    const v = r[k]
    if (typeof v === 'string' && v.trim() !== '') return v.trim()
  }
  return undefined
}

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, Math.max(1, max - 1))}…` : flat
}

const URL_RE = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#\s]+)([^?#\s]*)/i

export const hostOf = (url: string): string | null => {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#\s]+)/i.exec(url.trim()) ?? /^([a-z0-9.-]+(?::\d+)?)(?:[/?#]|$)/i.exec(url.trim())
  if (!m) return null
  return m[1]!.replace(/^www\./i, '')
}

export const shortUrl = (url: string): string => {
  const raw = url.trim()
  const m = URL_RE.exec(raw)
  if (!m || !/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^[a-z0-9.-]+(?::\d+)?(?:[/?#]|$)/i.test(raw)) return clip(raw, 48)
  const path = m[2]!.replace(/\/+$/, '')
  return clip(`${m[1]!.replace(/^www\./i, '')}${path}`, 48)
}

const coord = (input: unknown, key: string = 'coordinate'): string | undefined => {
  const v = rec(input)[key]
  if (Array.isArray(v) && v.length >= 2 && v.every(n => typeof n === 'number')) return `(${v[0]}, ${v[1]})`
  return undefined
}

const target = (input: unknown): string | undefined => {
  const named = str(input, 'element', 'ref', 'selector', 'text')
  if (named !== undefined) return clip(named, 40)
  return coord(input)
}

const arrayLen = (input: unknown): number | undefined => {
  const r = rec(input)
  for (const k of ['actions', 'steps', 'commands', 'calls']) {
    const v = r[k]
    if (Array.isArray(v)) return v.length
  }
  return undefined
}

const COMPUTER: Record<string, string> = {
  left_click: 'Clicked',
  right_click: 'Right-clicked',
  double_click: 'Double-clicked',
  triple_click: 'Triple-clicked',
  middle_click: 'Middle-clicked',
  hover: 'Hovered',
  mouse_move: 'Moved mouse',
  left_click_drag: 'Dragged',
  zoom: 'Zoomed',
  scroll_to: 'Scrolled to element',
}

const withTarget = (label: string, t: string | undefined): string => (t === undefined ? label : `${label} ${t}`)

const summaryOf = (input: unknown): string | undefined => {
  const s = str(input, 'action_summary')
  return s === undefined ? undefined : clip(s, 56)
}

const computerLabel = (input: unknown): string => {
  const action = str(input, 'action') ?? 'action'
  const summary = summaryOf(input)
  if (action === 'screenshot') return 'Took screenshot'
  if (action === 'zoom') return 'Zoomed in on screenshot'
  if (action === 'type') {
    if (summary !== undefined) return `Typed · ${summary}`
    const text = str(input, 'text')
    return text === undefined ? 'Typed' : `Typed ${Array.from(text).length} chars`
  }
  if (summary !== undefined && COMPUTER[action] !== undefined) return `${COMPUTER[action]} · ${summary}`
  if (summary !== undefined && action === 'key') return `Pressed ${clip(str(input, 'text') ?? '', 20)} · ${summary}`
  if (action === 'key') return withTarget('Pressed', str(input, 'text', 'key') === undefined ? undefined : clip(str(input, 'text', 'key')!, 30))
  if (action === 'scroll') return withTarget('Scrolled', str(input, 'scroll_direction', 'direction'))
  if (action === 'wait') {
    const d = rec(input).duration
    return typeof d === 'number' ? `Waited ${d}s` : 'Waited'
  }
  const base = COMPUTER[action]
  if (base !== undefined) return withTarget(base, target(input))
  return `Browser ${action.replace(/_/g, ' ')}`
}

const CHROME: Record<string, string> = {
  get_page_text: 'Read page text',
  read_page: 'Read page',
  read_network_requests: 'Read network requests',
  read_console_messages: 'Read console',
  tabs_context_mcp: 'Listed tabs',
  tabs_create_mcp: 'Opened new tab',
  tabs_close_mcp: 'Closed tab',
  resize_window: 'Resized window',
  gif_creator: 'Recorded GIF',
  shortcuts_list: 'Listed shortcuts',
  shortcuts_execute: 'Ran shortcut',
  list_connected_browsers: 'Listed browsers',
  select_browser: 'Selected browser',
  switch_browser: 'Switched browser',
  upload_image: 'Uploaded image',
  file_upload: 'Uploaded file',
  browser_snapshot: 'Read page snapshot',
  browser_take_screenshot: 'Took screenshot',
  browser_close: 'Closed browser',
  browser_navigate_back: 'Went back',
  browser_console_messages: 'Read console',
  browser_network_requests: 'Read network requests',
  browser_network_request: 'Read network request',
  browser_resize: 'Resized window',
  browser_handle_dialog: 'Handled dialog',
  browser_file_upload: 'Uploaded file',
  browser_wait_for: 'Waited',
  browser_drag: 'Dragged',
  browser_drop: 'Dropped',
  browser_emulate_media: 'Emulated media',
  browser_select_option: 'Selected option',
}

const navigateLabel = (url: string | undefined): string => {
  if (url === undefined) return 'Navigated'
  if (url === 'back') return 'Went back'
  if (url === 'forward') return 'Went forward'
  return `Opened ${shortUrl(url)}`
}

export const browserLabel = (tool: string, input: unknown, host?: string): string | null => {
  const name = browserName(tool)
  if (name === null) return null
  if (name === 'computer') return computerLabel(input)
  if (name === 'navigate' || name === 'browser_navigate') return navigateLabel(str(input, 'url'))
  if (name === 'find' || name === 'browser_find') {
    const q = str(input, 'query', 'text', 'element')
    return q === undefined ? 'Searched page' : `Found "${clip(q, 40)}"`
  }
  if (name === 'javascript_tool' || name === 'browser_evaluate' || name === 'browser_run_code_unsafe') {
    const h = str(input, 'url') !== undefined ? hostOf(str(input, 'url')!) ?? host : host
    return h === undefined ? 'Ran JS' : `Ran JS on ${h}`
  }
  if (name === 'browser_batch') {
    const inner = batchCalls(input)
    if (inner.length === 0) {
      const n = arrayLen(input)
      return n === undefined ? 'Ran browser steps' : `Ran ${n} browser step${n === 1 ? '' : 's'}`
    }
    const detail = countParts(inner)
    return `Ran ${inner.length} browser step${inner.length === 1 ? '' : 's'}${detail ? ` (${detail})` : ''}`
  }
  if (name === 'browser_click') return withTarget('Clicked', target(input))
  if (name === 'browser_hover') return withTarget('Hovered', target(input))
  if (name === 'browser_type') {
    const text = str(input, 'text')
    return text === undefined ? 'Typed' : `Typed "${clip(text, 30)}"`
  }
  if (name === 'browser_press_key') return withTarget('Pressed', str(input, 'key'))
  if (name === 'browser_fill_form' || name === 'form_input') {
    const summary = summaryOf(input)
    if (summary !== undefined) return `Filled field · ${summary}`
    const fields = rec(input).fields
    return Array.isArray(fields) ? `Filled ${fields.length} field${fields.length === 1 ? '' : 's'}` : 'Filled form field'
  }
  if (name === 'browser_tabs') {
    const a = str(input, 'action')
    return a === undefined ? 'Managed tabs' : `${a.charAt(0).toUpperCase()}${a.slice(1)} tabs`
  }
  return CHROME[name] ?? `Browser ${name.replace(/^browser_/, '').replace(/_/g, ' ')}`
}

export const batchCalls = (input: unknown): BrowserCallLike[] => {
  const actions = rec(input).actions
  if (!Array.isArray(actions)) return []
  return actions.flatMap(a => {
    const item = rec(a)
    return typeof item.name === 'string' ? [{ tool: `mcp__claude-in-chrome__${item.name}`, input: item.input }] : []
  })
}

const expandBatches = (calls: readonly BrowserCallLike[]): BrowserCallLike[] =>
  calls.flatMap(c => {
    if (browserName(c.tool) !== 'browser_batch') return [c]
    const inner = batchCalls(c.input)
    return inner.length > 0 ? inner.map(i => ({ ...i, isErrored: c.isErrored })) : [c]
  })

export const browserCategory = (tool: string, input: unknown): BrowserCategory => {
  const name = browserName(tool)
  if (name === null) return 'other'
  if (name === 'computer') {
    const a = str(input, 'action') ?? ''
    if (/click|hover|drag|mouse_move/.test(a)) return 'click'
    if (a === 'type' || a === 'key') return 'typed'
    if (a === 'screenshot' || a === 'zoom') return 'screenshot'
    if (a === 'scroll' || a === 'scroll_to') return 'scroll'
    return 'other'
  }
  if (/click|hover|drag/.test(name)) return 'click'
  if (/type|press_key|fill_form|form_input|select_option/.test(name)) return 'typed'
  if (/screenshot/.test(name)) return 'screenshot'
  if (/navigate/.test(name)) return 'navigate'
  if (/javascript|evaluate|run_code/.test(name)) return 'script'
  if (/get_page_text|read_|snapshot|find|console|network|tabs_context/.test(name)) return 'read'
  return 'other'
}

export const browserHost = (calls: readonly BrowserCallLike[]): string | undefined => {
  let host: string | undefined
  for (const c of expandBatches(calls)) {
    const url = str(c.input, 'url')
    const h = url === undefined ? null : hostOf(url)
    if (h !== null) host = h
  }
  return host
}

const NOUNS: [BrowserCategory, string, string][] = [
  ['click', 'click', 'clicks'],
  ['typed', 'typed', 'typed'],
  ['screenshot', 'screenshot', 'screenshots'],
  ['navigate', 'navigation', 'navigations'],
  ['script', 'script', 'scripts'],
  ['read', 'read', 'reads'],
  ['scroll', 'scroll', 'scrolls'],
]

const countParts = (calls: readonly BrowserCallLike[]): string => {
  const counts = new Map<BrowserCategory, number>()
  for (const c of calls) {
    const cat = browserCategory(c.tool, c.input)
    counts.set(cat, (counts.get(cat) ?? 0) + 1)
  }
  return NOUNS.flatMap(([cat, one, many]) => {
    const n = counts.get(cat) ?? 0
    return n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]
  }).slice(0, 4).join(', ')
}

export const browserRunText = (calls: readonly BrowserCallLike[], withFailed: boolean = false): string => {
  const host = browserHost(calls)
  const expanded = expandBatches(calls)
  const joined = countParts(expanded)
  const parts = joined ? joined.split(', ') : []
  const n = expanded.length
  const head = `Browsed ${host ?? 'page'} · ${n} action${n === 1 ? '' : 's'}`
  const detail = parts.length > 0 ? ` (${parts.join(', ')})` : ''
  const failed = withFailed ? calls.filter(c => c.isErrored).length : 0
  void parts
  return `${head}${detail}${failed > 0 ? ` · ${failed} failed` : ''}`
}
