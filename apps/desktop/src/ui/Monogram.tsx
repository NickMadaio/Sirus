/** A letter in a soft coloured square: a brand-neutral stand-in for a service's logo. */
export function Monogram({
  letter,
  rgb,
  size = 20,
}: {
  readonly letter: string
  /** An r g b triple such as "159 224 180". */
  readonly rgb: string
  readonly size?: number
}) {
  return (
    <span
      class="monogram"
      aria-hidden="true"
      style={{ '--mono-rgb': rgb, width: `${String(size)}px`, height: `${String(size)}px` }}
    >
      {letter.slice(0, 1).toUpperCase()}
    </span>
  )
}
