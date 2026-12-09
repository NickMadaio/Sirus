const CONTEXT = 2
const MAX_CELLS = 1_000_000

interface Op {
  readonly kind: ' ' | '-' | '+'
  readonly text: string
}

function lines(text: string): readonly string[] {
  if (text === '') return []
  const all = text.replaceAll('\r\n', '\n').split('\n')
  return all[all.length - 1] === '' ? all.slice(0, -1) : all
}

function lcs(a: readonly string[], b: readonly string[]): readonly Op[] {
  if (a.length * b.length > MAX_CELLS) {
    return [
      ...a.map((text): Op => ({ kind: '-', text })),
      ...b.map((text): Op => ({ kind: '+', text })),
    ]
  }
  const width = b.length + 1
  const table = new Uint32Array((a.length + 1) * width)
  const at = (i: number, j: number): number => table[i * width + j] ?? 0
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  const ops: Op[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      ops.push({ kind: ' ', text: a[i] ?? '' })
      i += 1
      j += 1
    } else if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) {
      ops.push({ kind: '-', text: a[i] ?? '' })
      i += 1
    } else {
      ops.push({ kind: '+', text: b[j] ?? '' })
      j += 1
    }
  }
  return ops
}

/** A compact unified diff for an approval card; empty string when nothing changed. */
export function unifiedDiff(label: string, before: string, after: string): string {
  const ops = lcs(lines(before), lines(after))
  const keep = new Set<number>()
  ops.forEach((op, index) => {
    if (op.kind === ' ') return
    for (
      let k = Math.max(0, index - CONTEXT);
      k <= Math.min(ops.length - 1, index + CONTEXT);
      k += 1
    )
      keep.add(k)
  })
  if (keep.size === 0) return ''
  const body = ops.flatMap((op, index) =>
    keep.has(index) ? [`${op.kind}${op.text}`] : index > 0 && keep.has(index - 1) ? ['...'] : [],
  )
  return [`--- a/${label}`, `+++ b/${label}`, ...body].join('\n')
}
