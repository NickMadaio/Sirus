/** ISO text for epoch seconds, or undefined when the number is not a representable date. */
export function isoFromSeconds(seconds: number | null | undefined): string | undefined {
  return seconds == null ? undefined : isoFromMillis(seconds * 1000)
}

/** ISO text for epoch milliseconds, or undefined when out of range. */
export function isoFromMillis(millis: number): string | undefined {
  const date = new Date(millis)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

/** Run `convert` over each element; elements that throw or return undefined are skipped. */
export function mapValid<T, R>(
  list: readonly T[],
  convert: (value: T) => R | undefined,
): readonly R[] {
  return list.flatMap((value) => {
    try {
      const out = convert(value)
      return out === undefined ? [] : [out]
    } catch {
      return []
    }
  })
}
