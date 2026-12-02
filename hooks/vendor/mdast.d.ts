export type MdNode = {
  type: string
  value?: string
  depth?: number
  lang?: string | null
  meta?: string | null
  ordered?: boolean | null
  start?: number | null
  checked?: boolean | null
  align?: ('left' | 'center' | 'right' | null)[] | null
  url?: string
  alt?: string | null
  label?: string | null
  identifier?: string
  referenceType?: string
  children?: MdNode[]
  position?: {
    start: { line: number; column: number; offset?: number }
    end: { line: number; column: number; offset?: number }
  }
}

export function fromMarkdown(source: string): MdNode
