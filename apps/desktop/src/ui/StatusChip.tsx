import { CHIP_LABEL, type Chip } from '../state/selectors.js'

/** A tiny capsule: tinted dot plus mono caps label. */
export function StatusChip({ chip }: { readonly chip: Exclude<Chip, null> }) {
  return (
    <span class={`chip chip-${chip}`}>
      <span class="chip-dot" aria-hidden="true" />
      {CHIP_LABEL[chip]}
    </span>
  )
}
