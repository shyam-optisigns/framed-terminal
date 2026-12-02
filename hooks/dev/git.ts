import { toLines } from './ansi'

export type NumstatEntry = { file: string; added: number; removed: number; isBinary: boolean }

export type BranchStatus = {
  branch: string
  upstream?: string
  ahead: number
  behind: number
  staged: number
  unstaged: number
  untracked: number
}

export const parseNumstat = (text: string): NumstatEntry[] => {
  const out: NumstatEntry[] = []
  for (const line of toLines(text)) {
    const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/)
    if (!m) continue
    const isBinary = m[1] === '-' || m[2] === '-'
    out.push({ file: m[3]!, added: isBinary ? 0 : parseInt(m[1]!, 10), removed: isBinary ? 0 : parseInt(m[2]!, 10), isBinary })
  }
  return out
}

export const parseBranchStatus = (text: string): BranchStatus => {
  const status: BranchStatus = { branch: '', ahead: 0, behind: 0, staged: 0, unstaged: 0, untracked: 0 }
  for (const line of toLines(text)) {
    if (line.startsWith('# branch.head ')) status.branch = line.slice('# branch.head '.length).trim()
    else if (line.startsWith('# branch.upstream ')) status.upstream = line.slice('# branch.upstream '.length).trim()
    else if (line.startsWith('# branch.ab ')) {
      const m = line.match(/\+(\d+)\s+-(\d+)/)
      if (m) {
        status.ahead = parseInt(m[1]!, 10)
        status.behind = parseInt(m[2]!, 10)
      }
    } else if (line.startsWith('1 ') || line.startsWith('2 ') || line.startsWith('u ')) {
      const xy = line.split(' ')[1] ?? '..'
      if (xy[0] !== '.' && xy[0] !== undefined) status.staged++
      if (xy[1] !== '.' && xy[1] !== undefined) status.unstaged++
    } else if (line.startsWith('? ')) status.untracked++
  }
  return status
}
