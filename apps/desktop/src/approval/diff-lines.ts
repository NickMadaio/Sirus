export type DiffKind = 'add' | 'del' | 'ctx' | 'gap'

export interface DiffLine {
  readonly kind: DiffKind
  readonly text: string
}

export interface ParsedDiff {
  /** The note the diff is about, from the `+++ b/<path>` line; empty when absent. */
  readonly title: string
  readonly lines: readonly DiffLine[]
}

function kindOf(line: string): DiffKind {
  if (line === '...') return 'gap'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'del'
  return 'ctx'
}

/** Reads the compact unified diff a tool previews: two header lines, then +, - and context lines. */
export function parseDiff(diff: string): ParsedDiff {
  const all = diff.replaceAll('\r\n', '\n').split('\n')
  const hasHeader = all[0]?.startsWith('--- ') === true && all[1]?.startsWith('+++ ') === true
  const body = hasHeader ? all.slice(2) : all
  const title = hasHeader ? (all[1] ?? '').replace(/^\+\+\+ (b\/)?/, '') : ''
  return {
    title,
    lines: body.map((line) => ({
      kind: kindOf(line),
      text: kindOf(line) === 'gap' ? '' : line.slice(1),
    })),
  }
}
