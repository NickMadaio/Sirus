import type { SetupStep } from '@sirus/app-api'
import { StarLit } from '../ui/icons-brand.js'
import { STEP_COPY } from './copy.js'
import { dotsFor, stepProgress, type FlowState } from './setup-flow.js'

interface Props {
  readonly flow: FlowState
  readonly completed: readonly SetupStep[]
}

/**
 * The steps across the top of the card as a constellation: done steps are lit stars, the current
 * one twinkles with its name, upcoming ones are hollow dots. A hairline joins them and draws
 * itself in when the step before it is done.
 */
export function Stepper({ flow, completed }: Props) {
  const { position, total } = stepProgress(flow)
  return (
    <nav class="setup-stepper" aria-label={`Setup, step ${String(position)} of ${String(total)}`}>
      <ol class="setup-dots" aria-label="Progress">
        {dotsFor(flow, completed).map((dot, index) => (
          <li
            key={dot.step}
            class={`setup-dot setup-dot-${dot.status}`}
            style={{ '--i': index }}
            aria-current={dot.status === 'current' ? 'step' : undefined}
          >
            <span class="setup-dot-mark" aria-hidden="true">
              {dot.status === 'todo' ? null : <StarLit size={16} />}
            </span>
            <span class="setup-dot-name">{STEP_COPY[dot.step].title}</span>
            <span class="sr-only">{dot.status === 'done' ? ', done' : ''}</span>
          </li>
        ))}
      </ol>
    </nav>
  )
}
