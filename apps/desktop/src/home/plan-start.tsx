import type { PermissionMode } from '@sirus/contracts'
import type { TurnView } from '../state/turn-view.js'
import { PlanIcon } from '../ui/icons-modes.js'

/**
 * True when the last turn was a plan and the chat is still in plan mode: the plan is on the page
 * and SIRUS is waiting for the go-ahead. A chat the user already moved to another mode is not.
 */
export function planAwaitsStart(last: TurnView | null, mode: PermissionMode): boolean {
  return (
    last !== null &&
    mode === 'plan' &&
    last.permissionMode === 'plan' &&
    last.state === 'done' &&
    last.ending === 'answered' &&
    last.answer !== null
  )
}

interface Props {
  readonly onStart: () => void
}

/** Under a plan: one button that leaves plan mode and tells SIRUS to go ahead. */
export function PlanStart({ onStart }: Props) {
  return (
    <section class="plan-start" aria-label="Start the plan">
      <span class="plan-start-icon">
        <PlanIcon size={16} />
      </span>
      <p class="plan-start-text">
        <strong>Ready when you are</strong>
        <span>Nothing has been changed. Start leaves plan mode and goes ahead.</span>
      </p>
      <button type="button" class="pill pill-accent" onClick={onStart}>
        Start
      </button>
    </section>
  )
}
