import type { TurnState } from '@sirus/contracts'
import { formatDuration } from '../state/selectors.js'

/** "Worked for 14 s · 5 steps". */
export function workedLabel(durationMs: number, steps: number): string {
  const base = `Worked for ${formatDuration(durationMs)}`
  if (steps <= 0) return base
  return `${base} · ${String(steps)} ${steps === 1 ? 'step' : 'steps'}`
}

interface CollapseInput {
  readonly state: TurnState
  readonly hasStats: boolean
  readonly hasError: boolean
}

/** Only a turn that finished successfully folds its plan and timeline away. */
export function canCollapse(input: CollapseInput): boolean {
  return input.state === 'done' && input.hasStats && !input.hasError
}
