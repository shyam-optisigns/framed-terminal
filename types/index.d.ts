export type LumenMarkdownInput = { surface: string; text: string; columns: number }

export type Lumen = {
  markdown: (input: LumenMarkdownInput) => Promise<unknown>
}

export type LumenBranchStatus = { branch: string; upstream?: string; ahead: number; behind: number; staged: number; unstaged: number; untracked: number }

export type LumenFile = { file: string; added: number; removed: number }

export type LumenTurnChange = { file: string; added: number; removed: number; hunks: string[]; shell: boolean }

export type LumenTurnNote = { durationMs: number; summary: string; changes?: LumenTurnChange[] }

export type LumenBookmark = { id: string; turn: number; messageIndex: number; label: string; createdAt: number }

declare module 'claude-code' {
  interface EngineInterface {
    lumenFramed: Lumen
  }
  interface PluginState {
    'lumen-framed': {
      bandHidden: boolean
      agentsHidden: boolean
      expanded: string[]
      git: LumenBranchStatus | null
      files: LumenFile[]
      turnNotes: LumenTurnNote[]
      searchQuery: string
      bookmarks: LumenBookmark[]
      promptLog: { text: string; at: number }[]
      turnLog: { durationMs: number; at: number }[]
      drawn: StateFamily<number>
      agents: unknown[]
      notice: { text: string; level: 'success' | 'warning' | 'danger'; until: number } | null
    }
  }
}
