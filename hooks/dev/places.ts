export type Places = { root: string; home: string }

export type PlacesLike = { root?: string; cwd?: string; home?: string }

export const placesOf = (p: PlacesLike): Places => ({ root: p.root ?? p.cwd ?? '', home: p.home ?? '' })

export const homeFrom = (env: { HOME?: string; USERPROFILE?: string }): string => env.HOME || env.USERPROFILE || ''

const slashes = (path: string): string => {
  const flat = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  return flat.length > 1 ? flat.replace(/\/+$/, '') : flat
}

const isDrive = (path: string): boolean => /^[a-z]:(\/|$)/i.test(path)

const fold = (path: string): string => (isDrive(path) ? path.toLowerCase() : path)

const below = (path: string, base: string): string | null => {
  if (base === '') return null
  const p = fold(path)
  const b = fold(base)
  if (p === b) return ''
  const prefix = b.endsWith('/') ? b : `${b}/`
  return p.startsWith(prefix) ? path.slice(prefix.length) : null
}

const SEGMENT_LIMIT = 6

export const compactPath = (path: string): string => {
  if (!(path.startsWith('/') || path.startsWith('~/') || isDrive(path))) return path
  const parts = path.split('/')
  if (parts.length <= SEGMENT_LIMIT) return path
  const head = parts.slice(0, 3)
  const tail = parts.slice(parts.length - 2)
  return head.concat('…', tail).join('/')
}

export const shortPath = (path: string, places: Places): string => {
  const flat = slashes(path)
  const rel = below(flat, slashes(places.root))
  if (rel !== null) return rel === '' ? '.' : compactPath(rel)
  const home = below(flat, slashes(places.home))
  if (home !== null) return compactPath(home === '' ? '~' : `~/${home}`)
  return compactPath(flat)
}

const ABS_IN_TEXT = /(^|[\s'"=(])((?:\/|[A-Za-z]:[\\/])[^\s'"`;|&<>()]+)/g

export const shortenPaths = (text: string, places: Places): string =>
  text.replace(ABS_IN_TEXT, (_m, lead: string, path: string) => `${lead}${shortPath(path, places)}`)

export type Stripped = { command: string; cwd: string | null }

const WORD = '(?:"(?:[^"\\\\`$]|\\$(?![({]))*"|\'[^\']*\'|(?:[^\\s;&|<>()`$"\'\\\\]|\\$(?![({]))+)'
const ASSIGN = `[A-Za-z_][A-Za-z0-9_]*=(?:${WORD})?`
const JOIN = '\\s*(?:&&|;)[ \\t]*(?=\\S)'

const PREFIXES: { re: RegExp; cd: boolean }[] = [
  { re: new RegExp(`^cd\\s+(${WORD})${JOIN}`), cd: true },
  { re: new RegExp(`^(?:export\\s+)?${ASSIGN}(?:\\s+${ASSIGN})*${JOIN}`), cd: false },
  { re: new RegExp(`^(?:source|\\.)\\s+${WORD}${JOIN}`), cd: false },
  { re: new RegExp(`^set(?:\\s+(?:[-+][A-Za-z]+|pipefail|errexit|nounset))+${JOIN}`), cd: false },
  { re: new RegExp(`^${ASSIGN}(?:\\s+${ASSIGN})*[ \\t]+(?=\\S)`), cd: false },
  { re: /^(?:time|nohup)[ \t]+(?=\S)/, cd: false },
]

const unquote = (word: string): string => (word.length >= 2 && (word[0] === '"' || word[0] === "'") && word[word.length - 1] === word[0] ? word.slice(1, -1) : word)

const normalize = (path: string): string => {
  const abs = path.startsWith('/')
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (out.length > 0 && out[out.length - 1] !== '..') out.pop()
      else if (!abs) out.push('..')
    } else out.push(part)
  }
  return (abs ? '/' : '') + out.join('/')
}

export const resolveDir = (dir: string, base: string, places: Places): string => {
  const flat = slashes(dir)
  if (flat === '~' || flat.startsWith('~/')) return places.home === '' ? flat : slashes(`${places.home}/${flat.slice(2)}`)
  if (isDrive(flat)) return flat
  if (flat.startsWith('/')) return normalize(flat)
  if (base === '') return flat
  return isDrive(base) ? slashes(`${base}/${flat}`) : normalize(`${base}/${flat}`)
}

export const stripShellPrefix = (command: string, places: Places, dangerous: (piece: string) => boolean): Stripped => {
  let rest = command.replace(/^\s+/, '')
  let cwd: string | null = null
  for (let guard = 0; guard < 12; guard++) {
    let hit = false
    for (const { re, cd } of PREFIXES) {
      const m = re.exec(rest)
      if (!m) continue
      if (dangerous(m[0])) return { command: rest, cwd }
      if (cd) {
        const dir = unquote(m[1]!)
        if (dir === '-' || dir === '') return { command: rest, cwd }
        cwd = resolveDir(dir, cwd ?? places.root, places)
      }
      rest = rest.slice(m[0].length)
      hit = true
      break
    }
    if (!hit) break
  }
  return { command: rest, cwd }
}
