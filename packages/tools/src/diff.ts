const CONTEXT = 3
const MAX_LCS_CELLS = 4_000_000

interface Op {
  readonly kind: ' ' | '-' | '+'
  readonly text: string
}

function splitLines(text: string): readonly string[] {
  if (text === '') return []
  const lines = text.split('\n')
  return lines[lines.length - 1] === '' ? lines.slice(0, -1) : lines
}

function lcsOps(a: readonly string[], b: readonly string[]): readonly Op[] {
  if (a.length * b.length > MAX_LCS_CELLS) {
    return [
      ...a.map((text): Op => ({ kind: '-', text })),
      ...b.map((text): Op => ({ kind: '+', text })),
    ]
  }
  const width = b.length + 1
  const table = new Uint32Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0)
    }
  }
  const ops: Op[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ kind: ' ', text: a[i] ?? '' })
      i += 1
      j += 1
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      ops.push({ kind: '-', text: a[i] ?? '' })
      i += 1
    } else {
      ops.push({ kind: '+', text: b[j] ?? '' })
      j += 1
    }
  }
  for (; i < a.length; i += 1) ops.push({ kind: '-', text: a[i] ?? '' })
  for (; j < b.length; j += 1) ops.push({ kind: '+', text: b[j] ?? '' })
  return ops
}

function diffOps(a: readonly string[], b: readonly string[]): readonly Op[] {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1
    endB -= 1
  }
  const keep = (lines: readonly string[]): Op[] => lines.map((text) => ({ kind: ' ', text }))
  return [
    ...keep(a.slice(0, start)),
    ...lcsOps(a.slice(start, endA), b.slice(start, endB)),
    ...keep(a.slice(endA)),
  ]
}

interface Hunk {
  readonly from: number
  readonly to: number
}

function hunkRanges(ops: readonly Op[]): readonly Hunk[] {
  const hunks: Hunk[] = []
  ops.forEach((op, index) => {
    if (op.kind === ' ') return
    const from = Math.max(0, index - CONTEXT)
    const to = Math.min(ops.length, index + CONTEXT + 1)
    const last = hunks[hunks.length - 1]
    if (last !== undefined && from <= last.to) hunks[hunks.length - 1] = { from: last.from, to }
    else hunks.push({ from, to })
  })
  return hunks
}

function renderHunk(ops: readonly Op[], { from, to }: Hunk): string {
  const before = ops.slice(0, from)
  const oldStart = before.filter((op) => op.kind !== '+').length + 1
  const newStart = before.filter((op) => op.kind !== '-').length + 1
  const body = ops.slice(from, to)
  const oldCount = body.filter((op) => op.kind !== '+').length
  const newCount = body.filter((op) => op.kind !== '-').length
  const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`
  return [header, ...body.map((op) => `${op.kind}${op.text}`)].join('\n')
}

export interface DiffStats {
  readonly added: number
  readonly removed: number
}

export function diffStats(before: string, after: string): DiffStats {
  const ops = diffOps(splitLines(before), splitLines(after))
  return {
    added: ops.filter((op) => op.kind === '+').length,
    removed: ops.filter((op) => op.kind === '-').length,
  }
}

/** A unified diff with three lines of context; empty string when nothing changed. */
export function unifiedDiff(label: string, before: string, after: string): string {
  const ops = diffOps(splitLines(before), splitLines(after))
  const hunks = hunkRanges(ops)
  if (hunks.length === 0) return ''
  const header = [`--- a/${label}`, `+++ b/${label}`]
  return [...header, ...hunks.map((hunk) => renderHunk(ops, hunk))].join('\n')
}
