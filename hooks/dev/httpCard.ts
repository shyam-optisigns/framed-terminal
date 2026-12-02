import { toLines } from './ansi'

export type HttpResponse = {
  status: number
  statusText: string
  headers: { name: string; value: string }[]
  bodyKind: 'json' | 'html' | 'text'
  body: string
}

const STATUS = /^HTTP\/[\d.]+\s+(\d{3})\s*(.*)$/

export const parseHttpResponse = (text: string): HttpResponse | null => {
  const lines = toLines(text)
  let i = 0
  while (i < lines.length && lines[i]!.trim() === '') i++
  let status: RegExpMatchArray | null = lines[i]?.match(STATUS) ?? null
  if (!status) return null
  let headers: { name: string; value: string }[] = []
  for (;;) {
    i++
    headers = []
    while (i < lines.length && lines[i]!.trim() !== '') {
      const m = lines[i]!.match(/^([A-Za-z0-9!#$%&'*+.^_`|~-]+):\s*(.*)$/)
      if (m) headers.push({ name: m[1]!, value: m[2]!.trim() })
      i++
    }
    let j = i
    while (j < lines.length && lines[j]!.trim() === '') j++
    const next = lines[j]?.match(STATUS)
    if (next && (headers.length === 0 || /^(?:1\d\d|30[1-8])$/.test(status[1]!))) {
      status = next
      i = j
      continue
    }
    i = j
    break
  }
  const body = lines.slice(i).join('\n').replace(/\s+$/, '')
  const contentType = (headers.find(h => h.name.toLowerCase() === 'content-type')?.value ?? '').toLowerCase()
  let bodyKind: HttpResponse['bodyKind'] = 'text'
  const trimmed = body.trimStart()
  if (/json/.test(contentType) || /^[{[]/.test(trimmed)) {
    try {
      JSON.parse(body)
      bodyKind = 'json'
    } catch {
      bodyKind = /html/.test(contentType) ? 'html' : 'text'
    }
  } else if (/html/.test(contentType) || /^<(?:!doctype|html)/i.test(trimmed)) bodyKind = 'html'
  return { status: parseInt(status[1]!, 10), statusText: status[2]!.trim(), headers, bodyKind, body }
}
