export interface GrowOptions {
  readonly lineHeight: number
  readonly maxLines: number
}

export interface Fit {
  readonly height: number
  readonly scrolls: boolean
}

/** The height a wrapping textarea takes for its content: one line up to `maxLines`, then scroll. */
export function fitTextarea(scrollHeight: number, { lineHeight, maxLines }: GrowOptions): Fit {
  const max = lineHeight * maxLines
  const wanted = Math.max(lineHeight, scrollHeight)
  return { height: Math.min(wanted, max), scrolls: wanted > max }
}
