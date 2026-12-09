import { useState } from 'preact/hooks'
import { ChevronIcon } from '../ui/icons.js'
import { planProgress } from '../state/selectors.js'
import type { TurnView } from '../state/turn-view.js'

/** "Step 3 of 7": the current step, with the checklist behind a chevron. */
export function PlanStrip({ view }: { readonly view: TurnView }) {
  const [open, setOpen] = useState(false)
  const progress = planProgress(view)
  if (view.plan === null || progress === null) return null
  const label = progress.finished
    ? `All ${String(progress.total)} steps`
    : `Step ${String(progress.current)} of ${String(progress.total)}`
  return (
    <div class="plan">
      <button
        type="button"
        class="plan-head"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v)
        }}
      >
        <span class="caption">{label}</span>
        <span class="plan-title">{progress.currentTitle}</span>
        <span class="plan-bars" aria-hidden="true">
          {view.plan.steps.map((step) => (
            <i key={step.id} class={`pbar pbar-${step.status}`} />
          ))}
        </span>
        <ChevronIcon class={open ? 'chev chev-open' : 'chev'} size={14} />
      </button>
      {open && (
        <ol class="plan-list">
          {view.plan.steps.map((step) => (
            <li key={step.id} class={`plan-step plan-${step.status}`}>
              <span class="plan-mark" aria-hidden="true" />
              <span>{step.title}</span>
              <span class="sr-only">{step.status}</span>
              {step.note !== undefined && <small>{step.note}</small>}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
