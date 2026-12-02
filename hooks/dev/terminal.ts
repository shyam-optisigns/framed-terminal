import { detectDepth } from '../theme/resolve'

export const TERM_ENV_KEYS = [
  'TERM',
  'TERM_PROGRAM',
  'TERM_PROGRAM_VERSION',
  'COLORTERM',
  'NO_COLOR',
  'FORCE_COLOR',
  'TMUX',
  'STY',
  'KITTY_WINDOW_ID',
  'GHOSTTY_RESOURCES_DIR',
  'WEZTERM_EXECUTABLE',
  'ITERM_SESSION_ID',
  'WT_SESSION',
  'VTE_VERSION',
  'KONSOLE_VERSION',
  'ALACRITTY_WINDOW_ID',
  'SSH_CONNECTION',
  'SSH_TTY',
  'LANG',
  'LC_ALL',
  'CLAUDE_CODE_DISABLE_MOUSE',
  'VSCODE_PID',
  'WARP_IS_LOCAL_SHELL_SESSION',
] as const

export type TermEnvKey = (typeof TERM_ENV_KEYS)[number]
export type TermEnv = Partial<Record<TermEnvKey, string>>

export type TerminalName =
  | 'kitty'
  | 'ghostty'
  | 'wezterm'
  | 'iterm'
  | 'apple-terminal'
  | 'vscode'
  | 'warp'
  | 'alacritty'
  | 'windows-terminal'
  | 'gnome'
  | 'konsole'
  | 'tmux-unknown'
  | 'unknown'

export type GraphicsProtocol = 'kitty' | 'iterm' | 'sixel' | 'none'

export type TerminalInfo = {
  name: TerminalName
  version?: string
  depth: 'truecolor' | '256' | '16'
  graphics: GraphicsProtocol
  isTmux: boolean
  isSsh: boolean
  isRemoteClipboardOnly: boolean
  unicode: boolean
  mouse: boolean
  noColor: boolean
}

export type LumenSetupState = {
  theme: string
  band: boolean
  diagramHints: boolean
  graphics: string
  toolOutput: string
  linear: boolean
}

const has = (value: string | undefined): boolean => typeof value === 'string' && value !== ''

const parseVersion = (value: string | undefined): number[] => {
  if (!has(value)) return []
  const parts: number[] = []
  for (const piece of (value as string).split('.')) {
    const n = parseInt(piece, 10)
    if (Number.isNaN(n)) break
    parts.push(n)
  }
  return parts
}

const versionAtLeast = (value: string | undefined, min: number[]): boolean => {
  const parts = parseVersion(value)
  if (parts.length === 0) return false
  for (let i = 0; i < min.length; i++) {
    const a = parts[i] ?? 0
    const b = min[i] as number
    if (a > b) return true
    if (a < b) return false
  }
  return true
}

const detectName = (env: TermEnv): TerminalName => {
  const program = env.TERM_PROGRAM ?? ''
  const term = env.TERM ?? ''
  if (has(env.KITTY_WINDOW_ID) || term === 'xterm-kitty') return 'kitty'
  if (has(env.GHOSTTY_RESOURCES_DIR) || program === 'ghostty' || term === 'xterm-ghostty') return 'ghostty'
  if (has(env.WEZTERM_EXECUTABLE) || program === 'WezTerm') return 'wezterm'
  if (has(env.ITERM_SESSION_ID) || program === 'iTerm.app') return 'iterm'
  if (program === 'vscode' || has(env.VSCODE_PID)) return 'vscode'
  if (program === 'WarpTerminal' || has(env.WARP_IS_LOCAL_SHELL_SESSION)) return 'warp'
  if (has(env.ALACRITTY_WINDOW_ID) || term === 'alacritty') return 'alacritty'
  if (has(env.WT_SESSION)) return 'windows-terminal'
  if (has(env.KONSOLE_VERSION)) return 'konsole'
  if (has(env.VTE_VERSION)) return 'gnome'
  if (program === 'Apple_Terminal') return 'apple-terminal'
  if (has(env.TMUX) || program === 'tmux') return 'tmux-unknown'
  return 'unknown'
}

const detectVersion = (name: TerminalName, env: TermEnv): string | undefined => {
  if (name === 'konsole' && has(env.KONSOLE_VERSION)) return env.KONSOLE_VERSION
  if (name === 'gnome' && has(env.VTE_VERSION)) return env.VTE_VERSION
  if (has(env.TERM_PROGRAM_VERSION) && name !== 'unknown' && name !== 'tmux-unknown') return env.TERM_PROGRAM_VERSION
  return undefined
}

const detectGraphics = (name: TerminalName, version: string | undefined, env: TermEnv): GraphicsProtocol => {
  switch (name) {
    case 'kitty':
    case 'ghostty':
    case 'wezterm':
      return 'kitty'
    case 'iterm':
      return 'iterm'
    case 'konsole':
      return 'sixel'
    case 'windows-terminal':
      return versionAtLeast(version, [1, 22]) ? 'sixel' : 'none'
    case 'vscode':
      return versionAtLeast(env.TERM_PROGRAM_VERSION, [1, 101]) ? 'sixel' : 'none'
    default:
      return (env.TERM ?? '').startsWith('foot') ? 'sixel' : 'none'
  }
}

export const detectTerminal = (env: TermEnv): TerminalInfo => {
  const name = detectName(env)
  const version = detectVersion(name, env)
  const isSsh = has(env.SSH_CONNECTION) || has(env.SSH_TTY)
  const locale = `${env.LC_ALL ?? ''} ${env.LANG ?? ''}`.toLowerCase()
  const info: TerminalInfo = {
    name,
    depth: detectDepth(env),
    graphics: detectGraphics(name, version, env),
    isTmux: has(env.TMUX) || (env.TERM_PROGRAM ?? '') === 'tmux',
    isSsh,
    isRemoteClipboardOnly: isSsh,
    unicode: locale.includes('utf-8') || locale.includes('utf8'),
    mouse: env.CLAUDE_CODE_DISABLE_MOUSE !== '1',
    noColor: has(env.NO_COLOR),
  }
  if (version !== undefined) info.version = version
  return info
}

const NAMES: Record<TerminalName, string> = {
  kitty: 'kitty',
  ghostty: 'Ghostty',
  wezterm: 'WezTerm',
  iterm: 'iTerm2',
  'apple-terminal': 'Apple Terminal',
  vscode: 'VS Code terminal',
  warp: 'Warp',
  alacritty: 'Alacritty',
  'windows-terminal': 'Windows Terminal',
  gnome: 'GNOME Terminal (VTE)',
  konsole: 'Konsole',
  'tmux-unknown': 'tmux (outer terminal unknown)',
  unknown: 'Unknown terminal',
}

const mark = (ok: boolean): string => (ok ? '✓' : '✗')

const row = (label: string, ok: boolean, note: string): string => `| ${label} | ${mark(ok)} | ${note} |`

const GRAPHICS_NOTE: Record<GraphicsProtocol, string> = {
  kitty: 'kitty graphics protocol',
  iterm: 'iTerm2 inline images',
  sixel: 'sixel',
  none: 'none, charts use text art',
}

const alert = (kind: string, title: string, lines: string[]): string[] => [
  `> [!${kind}]`,
  `> **${title}**`,
  ...lines.map(l => (l === '' ? '>' : `> ${l}`)),
  '',
]

const fenced = (lang: string, body: string[]): string[] => ['```' + lang, ...body, '```']

export const setupReport = (info: TerminalInfo, lumen: LumenSetupState): string => {
  const out: string[] = []
  const label = info.version ? `${NAMES[info.name]} ${info.version}` : NAMES[info.name]
  out.push('# lumen setup', '', `Detected: **${label}**`, '')
  out.push('| Capability | Status | Notes |', '| --- | --- | --- |')
  out.push(row('Color', info.depth !== '16' && !info.noColor, info.noColor ? 'NO_COLOR is set' : info.depth))
  out.push(row('Unicode', info.unicode, info.unicode ? 'UTF-8 locale' : 'locale is not UTF-8'))
  out.push(row('Graphics', info.graphics !== 'none', GRAPHICS_NOTE[info.graphics]))
  out.push(row('Mouse', info.mouse, info.mouse ? 'copy buttons clickable' : 'disabled by CLAUDE_CODE_DISABLE_MOUSE'))
  out.push(row('tmux', !info.isTmux, info.isTmux ? 'running inside tmux' : 'not in tmux'))
  out.push(row('Clipboard', !info.isRemoteClipboardOnly, info.isRemoteClipboardOnly ? 'SSH session, OSC 52 only' : 'local'))
  out.push('')

  const advice: string[] = []
  if (info.isTmux) {
    advice.push(
      ...alert('IMPORTANT', 'tmux blocks images and clipboard escapes', [
        'Allow passthrough so graphics and OSC 52 reach the outer terminal. Add this to `~/.tmux.conf`, then reload.',
        '',
        ...fenced('tmux', ['set -g allow-passthrough on']),
        '',
        ...fenced('bash', ['tmux source-file ~/.tmux.conf']),
      ]),
    )
  }
  if (info.noColor) {
    advice.push(
      ...alert('NOTE', 'NO_COLOR is set', [
        'lumen draws the monochrome theme. Unset it to get colors.',
        '',
        ...fenced('bash', ['unset NO_COLOR']),
      ]),
    )
  } else if (info.depth !== 'truecolor') {
    const apple = info.name === 'apple-terminal'
    advice.push(
      ...alert('WARNING', apple ? 'Apple Terminal tops out at 256 colors' : `Only ${info.depth} colors detected`, [
        apple
          ? 'Themes are downsampled to the 256 palette. For truecolor, switch to Ghostty, kitty, iTerm2 or WezTerm.'
          : 'Try a truecolor terminal such as Ghostty, kitty, iTerm2 or WezTerm, or declare support if yours has it.',
        '',
        ...fenced('bash', ['export COLORTERM=truecolor']),
      ]),
    )
  }
  if (!info.unicode) {
    advice.push(
      ...alert('WARNING', 'Locale is not UTF-8', [
        'Box drawing and symbols may render as garbage. Set a UTF-8 locale.',
        '',
        ...fenced('bash', ['export LANG=en_US.UTF-8']),
      ]),
    )
  }
  if (!info.mouse) {
    advice.push(
      ...alert('NOTE', 'Mouse is disabled', [
        'Copy buttons cannot be clicked. Re-enable the mouse, or select text with your terminal\'s own selection.',
        '',
        ...fenced('bash', ['unset CLAUDE_CODE_DISABLE_MOUSE']),
      ]),
    )
  }
  if (info.graphics === 'none') {
    advice.push(
      ...alert('NOTE', 'No image protocol detected', [
        'Charts and diagrams fall back to text art. Ghostty, kitty, WezTerm and iTerm2 draw them as images.',
        ...(info.name === 'vscode'
          ? ['VS Code 1.101 or newer can show images when `terminal.integrated.enableImages` is on.']
          : []),
      ]),
    )
  } else if (info.name === 'vscode') {
    advice.push(
      ...alert('NOTE', 'VS Code images need a setting', [
        'Enable inline images in VS Code settings.',
        '',
        ...fenced('json', ['{', '  "terminal.integrated.enableImages": true', '}']),
      ]),
    )
  }
  if (info.isSsh) {
    advice.push(
      ...alert('NOTE', 'Remote session', [
        'Clipboard writes use OSC 52 only. Your local terminal must allow OSC 52 for copy to work.',
      ]),
    )
  }

  if (advice.length > 0) {
    out.push('## Fix-its', '', ...advice)
  }

  out.push('## Recommended settings', '')
  out.push('Open `/config` and pick the lumen options, or set them directly in the settings file.', '')
  out.push('| Option | Current | Suggested |', '| --- | --- | --- |')
  const suggestedGraphics = info.graphics === 'none' ? 'text' : 'auto'
  out.push(`| theme | ${lumen.theme} | ${info.depth === 'truecolor' && !info.noColor ? lumen.theme : 'high-contrast'} |`)
  out.push(`| band | ${lumen.band} | true |`)
  out.push(`| diagramHints | ${lumen.diagramHints} | true |`)
  out.push(`| graphics | ${lumen.graphics} | ${suggestedGraphics} |`)
  out.push(`| toolOutput | ${lumen.toolOutput} | ${lumen.toolOutput} |`)
  out.push(`| linear | ${lumen.linear} | ${lumen.linear} |`)
  out.push('')
  out.push('Add to `~/.claude/settings.json`:', '')
  out.push(
    ...fenced('json', [
      '{',
      '  "pluginConfigs": {',
      '    "lumen@lumen": {',
      '      "options": {',
      `        "theme": "${info.depth === 'truecolor' && !info.noColor ? lumen.theme : 'high-contrast'}",`,
      '        "band": true,',
      '        "diagramHints": true,',
      `        "graphics": "${suggestedGraphics}",`,
      `        "toolOutput": "${lumen.toolOutput}"`,
      '      }',
      '    }',
      '  }',
      '}',
    ]),
  )
  return out.join('\n') + '\n'
}
