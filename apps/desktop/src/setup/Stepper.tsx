import type { SetupStep } from '@sirus/app-api'
import { CheckIcon } from '../ui/icons.js'
import { STEP_COPY } from './copy.js'
import { dotsFor, stepProgress, type FlowState } from './setup-flow.js'

interface Props {
  readonly flow: FlowState
  readonly completed: readonly SetupStep[]
}

/** The numbered steps across the top of the card: done ones tick, the current one is lit. */
export function Stepper({ flow, completed }: Props) {
  const { position, total, percent } = stepProgress(flow)
  return (
    <nav class="setup-stepper" aria-label={`Setup, step ${String(position)} of ${String(total)}`}>
      <ol class="setup-dots" aria-label="Progress">
        {dotsFor(flow, completed).map((dot, index) => (
          <li
            key={dot.step}
            class={`setup-dot setup-dot-${dot.status}`}
            aria-current={dot.status === 'current' ? 'step' : undefined}
          >
            <span class="setup-dot-mark" aria-hidden="true">
              {dot.status === 'done' ? <CheckIcon size={11} /> : String(index + 1)}
            </span>
            <span class="setup-dot-name">{STEP_COPY[dot.step].title}</span>
            <span class="sr-only">{dot.status === 'done' ? ', done' : ''}</span>
          </li>
        ))}
      </ol>
      <div class="setup-track" aria-hidden="true">
        <span class="setup-track-fill" style={{ width: `${String(percent)}%` }} />
      </div>
    </nav>
  )
}
