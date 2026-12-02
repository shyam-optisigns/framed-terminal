import type { AlertKind, Block, Inline } from '../contracts'
import { parse } from '../parse'
import type { Msg } from './search'

export type ExportTheme = {
  background: string
  text: string
  muted: string
  accent: string
  heading: string
  border: string
  inlineCode: string
  link: string
  success: string
  danger: string
  warning: string
  info: string
}

export type ExportOptions = { title: string; theme: ExportTheme; generatedAt: string }

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const safeColor = (c: string, fallback: string): string => (/^#[0-9a-fA-F]{3,8}$/.test(c) || /^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/.test(c) ? c : fallback)

const safeHref = (href: string): string | null => {
  const h = href.trim()
  return /^(https?:\/\/|mailto:)[^\s\u0000-\u001f\u007f]+$/i.test(h) ? h : null
}

const inlines = (xs: readonly Inline[]): string => xs.map(inline).join('')

const inline = (x: Inline): string => {
  switch (x.type) {
    case 'text':
      return escapeHtml(x.value)
    case 'strong':
      return `<strong>${inlines(x.children)}</strong>`
    case 'emphasis':
      return `<em>${inlines(x.children)}</em>`
    case 'delete':
      return `<del>${inlines(x.children)}</del>`
    case 'code':
      return `<code>${escapeHtml(x.value)}</code>`
    case 'link': {
      const href = safeHref(x.href)
      return href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${inlines(x.children)}</a>` : inlines(x.children)
    }
    case 'image':
      return `<span class="img">[image${x.alt ? `: ${escapeHtml(x.alt)}` : ''}]</span>`
    case 'break':
      return '<br>'
    case 'footnoteRef':
      return `<sup>${escapeHtml(x.label)}</sup>`
    case 'html':
      return escapeHtml(x.value)
  }
}

const ALERT_COLOR: Record<AlertKind, keyof ExportTheme> = {
  note: 'info',
  tip: 'success',
  important: 'accent',
  warning: 'warning',
  caution: 'danger',
}

const slug = (lang: string): string => lang.replace(/[^a-zA-Z0-9_+-]/g, '').slice(0, 24)

const blocks = (xs: readonly Block[]): string => xs.map(block).join('\n')

const block = (b: Block): string => {
  switch (b.type) {
    case 'heading':
      return `<h${b.depth}>${inlines(b.children)}</h${b.depth}>`
    case 'paragraph':
      return `<p>${inlines(b.children)}</p>`
    case 'code': {
      const cls = b.lang && slug(b.lang) ? ` class="language-${slug(b.lang)}"` : ''
      return `<pre><code${cls}>${escapeHtml(b.value)}</code></pre>`
    }
    case 'quote':
      return `<blockquote>${blocks(b.children)}</blockquote>`
    case 'alert':
      return `<aside class="alert ${b.kind}"><strong class="alert-title">${escapeHtml(b.kind.toUpperCase())}</strong>${blocks(b.children)}</aside>`
    case 'list': {
      const tag = b.ordered ? 'ol' : 'ul'
      const start = b.ordered && b.start !== 1 ? ` start="${Math.trunc(b.start) || 1}"` : ''
      const items = b.items
        .map(it => {
          const box = it.checked === null ? '' : `<input type="checkbox" disabled${it.checked ? ' checked' : ''}> `
          return `<li${it.checked === null ? '' : ' class="task"'}>${box}${blocks(it.children)}</li>`
        })
        .join('')
      return `<${tag}${start}>${items}</${tag}>`
    }
    case 'table': {
      const style = (i: number): string => {
        const a = b.align[i]
        return a ? ` style="text-align:${a}"` : ''
      }
      const head = b.header.map((c, i) => `<th${style(i)}>${inlines(c)}</th>`).join('')
      const rows = b.rows.map(r => `<tr>${r.map((c, i) => `<td${style(i)}>${inlines(c)}</td>`).join('')}</tr>`).join('')
      return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`
    }
    case 'rule':
      return '<hr>'
    case 'details':
      return `<details><summary>${escapeHtml(b.summary)}</summary>${blocks(b.children)}</details>`
    case 'math':
      return `<pre class="math"><code>${escapeHtml(b.value)}</code></pre>`
    case 'html':
      return `<pre class="raw"><code>${escapeHtml(b.value)}</code></pre>`
    case 'footnotes':
      return `<section class="footnotes"><ol>${b.items.map(i => `<li>${escapeHtml(i.label)}: ${blocks(i.children)}</li>`).join('')}</ol></section>`
  }
}

const oneLine = (s: string, max: number): string => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length <= max ? one : `${one.slice(0, max - 1)}…`
}

const inputSummary = (input: unknown): string => {
  if (typeof input === 'string') return input
  if (input && typeof input === 'object') {
    const rec = input as Record<string, unknown>
    for (const k of ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt']) {
      const v = rec[k]
      if (typeof v === 'string' && v.length > 0) return v
    }
    try {
      return JSON.stringify(input) ?? ''
    } catch {
      return ''
    }
  }
  return ''
}

const tools = (uses: Msg['toolUses']): string => {
  if (uses.length === 0) return ''
  const rows = uses
    .map(u => {
      const name = escapeHtml(u.tool ?? u.name ?? 'tool')
      const summary = escapeHtml(oneLine(inputSummary(u.input) || u.text || '', 120))
      return `<li class="${u.isError ? 'err' : 'ok'}"><span class="tool-name">${name}</span> <span class="tool-input">${summary}</span></li>`
    })
    .join('')
  return `<details class="tools"><summary>${uses.length} tool call${uses.length === 1 ? '' : 's'}</summary><ul>${rows}</ul></details>`
}

const css = (th: ExportTheme): string => {
  const c = (k: keyof ExportTheme, f: string): string => safeColor(th[k], f)
  return `:root{color-scheme:light dark;--bg:${c('background', '#ffffff')};--text:${c('text', '#222222')};--muted:${c('muted', '#777777')};--accent:${c('accent', '#5555ff')};--heading:${c('heading', '#111111')};--border:${c('border', '#cccccc')};--code:${c('inlineCode', '#aa3377')};--link:${c('link', '#0066cc')};--success:${c('success', '#228822')};--danger:${c('danger', '#cc2222')};--warning:${c('warning', '#aa7700')};--info:${c('info', '#2277aa')}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:860px;margin:0 auto;padding:24px 16px 64px}
header{border-bottom:1px solid var(--border);margin-bottom:24px;padding-bottom:12px}
header h1{margin:0;font-size:22px;color:var(--heading)}
header .meta{color:var(--muted);font-size:13px}
.msg{margin:18px 0}
.user .bubble{background:color-mix(in srgb,var(--accent) 14%,var(--bg));border:1px solid var(--border);border-radius:14px;padding:10px 14px;white-space:pre-wrap;margin-left:auto;max-width:85%;width:fit-content}
.who{color:var(--muted);font-size:12px;margin-bottom:4px;text-transform:uppercase;letter-spacing:.04em}
.assistant .body{padding:0 2px}
h1,h2,h3,h4,h5,h6{color:var(--heading);line-height:1.3}
a{color:var(--link)}
code{color:var(--code);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em}
pre{background:color-mix(in srgb,var(--text) 6%,var(--bg));border:1px solid var(--border);border-radius:8px;padding:10px 12px;overflow:auto}
pre code{color:var(--text)}
blockquote{margin:8px 0;padding:2px 12px;border-left:3px solid var(--border);color:var(--muted)}
.table-wrap{overflow:auto}
table{border-collapse:collapse;margin:8px 0}
th,td{border:1px solid var(--border);padding:4px 10px}
th{color:var(--heading);background:color-mix(in srgb,var(--text) 5%,var(--bg))}
hr{border:0;border-top:1px solid var(--border)}
li.task{list-style:none;margin-left:-1.2em}
details{margin:8px 0}
summary{cursor:pointer;color:var(--muted)}
.alert{border-left:4px solid var(--info);background:color-mix(in srgb,var(--info) 10%,var(--bg));padding:6px 12px;margin:10px 0;border-radius:4px}
.alert.tip{border-color:var(--success);background:color-mix(in srgb,var(--success) 10%,var(--bg))}
.alert.important{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,var(--bg))}
.alert.warning{border-color:var(--warning);background:color-mix(in srgb,var(--warning) 10%,var(--bg))}
.alert.caution{border-color:var(--danger);background:color-mix(in srgb,var(--danger) 10%,var(--bg))}
.alert-title{display:block;font-size:12px;letter-spacing:.05em}
.tools ul{list-style:none;padding-left:8px;margin:4px 0;font-size:13px}
.tool-name{color:var(--accent);font-family:ui-monospace,Menlo,monospace}
.tool-input{color:var(--muted);font-family:ui-monospace,Menlo,monospace}
li.err .tool-name{color:var(--danger)}`
}

export const exportHtml = (messages: readonly Msg[], opts: ExportOptions): string => {
  const parts: string[] = []
  for (const m of messages) {
    const hasResults = (m.toolResults?.length ?? 0) > 0
    if (m.role === 'user') {
      if (m.text.trim().length === 0 || hasResults) continue
      parts.push(`<section class="msg user"><div class="who">You</div><div class="bubble">${escapeHtml(m.text)}</div></section>`)
    } else {
      const body = m.text.trim().length > 0 ? blocks(parse(m.text)) : ''
      const used = tools(m.toolUses)
      if (body === '' && used === '') continue
      parts.push(`<section class="msg assistant"><div class="who">Claude</div><div class="body">${body}${used}</div></section>`)
    }
  }
  const title = escapeHtml(opts.title)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
${css(opts.theme)}
</style>
</head>
<body>
<main>
<header><h1>${title}</h1><div class="meta">Generated ${escapeHtml(opts.generatedAt)} · ${parts.length} message${parts.length === 1 ? '' : 's'}</div></header>
${parts.join('\n')}
</main>
</body>
</html>
`
}
