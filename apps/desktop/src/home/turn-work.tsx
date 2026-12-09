import { useState } from 'preact/hooks'
import type { TurnView } from '../state/turn-view.js'
import { ChevronIcon } from '../ui/icons.js'
import { PlanStrip } from './PlanStrip.js'
import { Timeline } from './Timeline.js'
import { canCollapse, workedLabel } from './worked-label.js'

/**
 * The plan strip and tool timeline. A turn that finished successfully folds them behind one
 * dim "Worked for 14 s · 5 steps" line; every other turn shows them in full.
 */
export function TurnWork({ view }: { readonly view: TurnView }) {
  const [open, setOpen] = useState(false)
  const stats = view.stats
  const collapsible =
    stats !== null &&
    canCollapse({ state: view.state, hasStats: true, hasError: view.error !== null })
  const detail = (
    <>
      <PlanStrip view={view} />
      <Timeline items={view.timeline} />
    </>
  )
  if (!collapsible) return detail
  return (
    <div class="worked">
      <button
        type="button"
        class="worked-toggle"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value)
        }}
      >
        <span>{workedLabel(stats.durationMs, stats.steps)}</span>
        <ChevronIcon class="worked-chevron" />
      </button>
      {open && <div class="worked-body">{detail}</div>}
    </div>
  )
}
