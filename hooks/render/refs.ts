export type RepoRefs = { origin: string; base: string; kind: 'github' | 'gitlab' }

const SEGMENT = /^[\w.-]+$/
const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i

const build = (host: string, port: string, path: string, keepPort: boolean): RepoRefs | null => {
  const h = host.toLowerCase()
  if (!HOST.test(h)) return null
  const segs = path.replace(/[?#].*$/, '').split('/').filter(s => s !== '')
  if (segs.length < 2) return null
  const last = segs[segs.length - 1]!.replace(/\.git$/i, '')
  segs[segs.length - 1] = last
  if (!segs.every(s => SEGMENT.test(s) && s !== '.' && s !== '..')) return null
  const origin = `https://${h}${keepPort && port ? `:${port}` : ''}`
  return { origin, base: `${origin}/${segs.join('/')}`, kind: h === 'github.com' || h === 'www.github.com' ? 'github' : 'gitlab' }
}

export const parseRemote = (remote: string): RepoRefs | null => {
  const url = remote.trim()
  if (url === '' || /\s/.test(url)) return null
  const web = /^(ssh|https?|git|git\+ssh|ssh\+git):\/\/(?:[^/]*@)?([^/:@]+)(?::(\d+))?\/(.+)$/i.exec(url)
  if (web) return build(web[2]!, web[3] ?? '', web[4]!, /^https?$/i.test(web[1]!))
  const scp = /^(?:[^@/\s]+@)?([^:/\s@]+):(?!\/)(.+)$/.exec(url)
  if (scp) return build(scp[1]!, '', scp[2]!, false)
  return null
}

const REF = /^([^!#]+\/[^!#/]+)?([!#])(\d{1,7})$/

export const refHref = (token: string, refs: RepoRefs): string | null => {
  const m = REF.exec(token)
  if (!m) return null
  const [, slug, mark, num] = m
  if (mark === '!' && refs.kind === 'github') return null
  let base = refs.base
  if (slug !== undefined) {
    const segs = slug.split('/')
    if (segs.length < 2 || !segs.every(s => SEGMENT.test(s) && s !== '.' && s !== '..') || segs[segs.length - 1]!.includes('.')) return null
    base = `${refs.origin}/${slug}`
  }
  if (mark === '!') return `${base}/-/merge_requests/${num}`
  return refs.kind === 'github' ? `${base}/issues/${num}` : `${base}/-/issues/${num}`
}
