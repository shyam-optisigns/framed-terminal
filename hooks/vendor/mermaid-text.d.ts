export type AsciiOptions = {
  useAscii?: boolean
  paddingX?: number
  paddingY?: number
  boxBorderPadding?: number
  colorMode?: 'none' | 'ansi16' | 'ansi256' | 'truecolor' | 'html' | 'auto'
}
export function renderMermaidAscii(source: string, options?: AsciiOptions): string
export function setChartSize(width: number, height: number): void
