const MAX_DISTANCE = 2

/** Edit distance between two strings (insert, delete, substitute). */
export function levenshtein(a: string, b: string): number {
  const first = Array.from({ length: b.length + 1 }, (_, index) => index)
  const last = Array.from(a).reduce<readonly number[]>(
    (previous, charA, i) =>
      Array.from(b).reduce<number[]>(
        (row, charB, j) => [
          ...row,
          Math.min(
            (previous[j + 1] ?? 0) + 1,
            (row[j] ?? 0) + 1,
            (previous[j] ?? 0) + (charA === charB ? 0 : 1),
          ),
        ],
        [i + 1],
      ),
    first,
  )
  return last[b.length] ?? 0
}

const normalize = (name: string): string =>
  name
    .toLowerCase()
    .replace(/^(functions?|tools?)[.:]/, '')
    .replace(/[^a-z0-9]/g, '')

export interface NameMatch {
  readonly name: string
  /** True when the model's spelling was not exact. */
  readonly repaired: boolean
}

/**
 * Find the offered tool the model meant. Exact first, then equal after
 * ignoring case, separators and a `functions.` prefix, then the closest name
 * within edit distance 2. A near-miss must be a unique best and shorter than
 * half the target's length, so short names like `ls` and `rm` never swap.
 */
export function matchToolName(name: string, offered: readonly string[]): NameMatch | undefined {
  if (offered.includes(name)) return { name, repaired: false }
  const wanted = normalize(name)
  const same = offered.find((candidate) => normalize(candidate) === wanted)
  if (same !== undefined) return { name: same, repaired: true }
  const scored = offered
    .map((candidate) => ({ candidate, distance: levenshtein(wanted, normalize(candidate)) }))
    .filter(({ candidate, distance }) => {
      return distance <= MAX_DISTANCE && distance * 2 < normalize(candidate).length
    })
    .sort((x, y) => x.distance - y.distance)
  const [best, second] = scored
  if (best === undefined || second?.distance === best.distance) return undefined
  return { name: best.candidate, repaired: true }
}
