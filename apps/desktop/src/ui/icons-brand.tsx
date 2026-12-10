import { Svg, type IconProps } from './icons.js'

/** The concave four-point star on a 16 grid: long thin spikes N, E, S and W. */
const STAR_16 =
  'M8 1.5C8.4 5.4 10.6 7.6 14.5 8C10.6 8.4 8.4 10.6 8 14.5C7.6 10.6 5.4 8.4 1.5 8C5.4 7.6 7.6 5.4 8 1.5Z'

export interface BinaryMarkProps {
  readonly size?: number
  readonly class?: string
  /** Sirius B, the gold companion, dims when the link it stands for is off. Default: lit. */
  readonly lit?: boolean
}

/** Below this size the orbit arc is only noise; the gold dot stays. */
const ARC_MIN_SIZE = 20

/**
 * The SIRUS mark: Sirius A (a four-point star) with Sirius B (a small gold dot) on a faint
 * orbit arc. Decorative: put the product name next to it.
 */
export function BinaryMark({ size = 24, class: className, lit = true }: BinaryMarkProps) {
  return (
    <svg
      class={className === undefined ? 'binary-mark' : `binary-mark ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M11 2C11.5 7.2 14.8 10.5 20 11C14.8 11.5 11.5 14.8 11 20C10.5 14.8 7.2 11.5 2 11C7.2 10.5 10.5 7.2 11 2Z"
        fill="#EEF5FF"
      />
      {size >= ARC_MIN_SIZE && (
        <path
          d="M13.5 1.6A9.6 9.6 0 0 1 22.4 9.5"
          stroke="#BFD8FF"
          stroke-opacity=".3"
          fill="none"
        />
      )}
      <circle
        class="binary-dwarf"
        cx="19.2"
        cy="4.8"
        r={size >= ARC_MIN_SIZE ? 1.7 : 2.2}
        fill="#FFC86B"
        opacity={lit ? 1 : 0.35}
      />
    </svg>
  )
}

/** A four-point star, outline only: an unlit step or an off toggle. */
export const StarOutline = (p: IconProps) => (
  <Svg {...p}>
    <path d={STAR_16} />
  </Svg>
)

/** A four-point star, filled: a lit step or an on toggle. */
export const StarLit = (p: IconProps) => (
  <Svg {...p}>
    <path d={STAR_16} fill="currentColor" />
  </Svg>
)

/** Orion's belt: three small dots on a diagonal. The "more" glyph and a quiet footer rule. */
export function Belt({ size = 24, class: className }: IconProps) {
  return (
    <svg
      class={className}
      width={size}
      height={size / 2}
      viewBox="0 0 24 12"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="2" cy="2" r="2" />
      <circle cx="12" cy="6" r="2" />
      <circle cx="22" cy="10" r="2" />
    </svg>
  )
}
