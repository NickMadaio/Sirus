import type { PermissionMode } from '@sirus/contracts'
import { Svg, type IconProps } from './icons.js'

/** Asks every time: a hand held up. */
export const AskIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 2.2c3 1.2 4.6 1.4 5.2 1.5v3.7c0 3-2.1 5.1-5.2 6.4C4.9 12.5 2.8 10.4 2.8 7.4V3.7c.6-.1 2.2-.3 5.2-1.5Z" />
  </Svg>
)
/** Asks for changes: a shield with a tick. */
export const GuardIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 2.2c3 1.2 4.6 1.4 5.2 1.5v3.7c0 3-2.1 5.1-5.2 6.4C4.9 12.5 2.8 10.4 2.8 7.4V3.7c.6-.1 2.2-.3 5.2-1.5Z" />
    <path d="m5.8 8 1.7 1.7L10.4 6.4" />
  </Svg>
)
/** Auto-accept edits: a pencil. */
export const EditsIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.5 3.5 12.5 5.5 5.5 12.5 3 13l.5-2.5z" />
    <path d="m9 5 2 2" />
  </Svg>
)
/** Plan only: a short checklist. */
export const PlanIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.5 4.5h6M6.5 8h6M6.5 11.5h6" />
    <path d="M3.2 4.5h.1M3.2 8h.1M3.2 11.5h.1" />
  </Svg>
)
/** Don't ask: a bolt. */
export const BoltIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8.8 2.2 4 9h3.4l-.6 4.8L12 7H8.6z" />
  </Svg>
)

const BY_MODE: Readonly<Record<PermissionMode, (p: IconProps) => preact.JSX.Element>> = {
  ask: AskIcon,
  smart: GuardIcon,
  edits: EditsIcon,
  plan: PlanIcon,
  auto: BoltIcon,
}

export function ModeIcon({
  mode,
  size,
}: {
  readonly mode: PermissionMode
  readonly size?: number
}) {
  const Icon = BY_MODE[mode]
  return <Icon {...(size === undefined ? {} : { size })} />
}
