import { SETUP_STEPS, type SetupStep } from '@sirus/app-api'

/** Where the user is in the one-step-per-screen flow. Plain data; the view only draws it. */
export interface FlowState {
  readonly index: number
}

export type FlowAction = 'next' | 'back' | { readonly goto: SetupStep }

export const FLOW_STEPS: readonly SetupStep[] = SETUP_STEPS

const LAST = FLOW_STEPS.length - 1

/** The step the flow opens on: the first one not yet done (or the first, to run it again). */
export function startIndex(completed: readonly SetupStep[], rerun: boolean): number {
  if (rerun) return 0
  const index = FLOW_STEPS.findIndex((step) => !completed.includes(step))
  return index < 0 ? 0 : index
}

/** `at` opens the flow on one step (the Brain view's "Locate…" goes straight to the brain step). */
export function initialFlow(
  completed: readonly SetupStep[] = [],
  rerun = false,
  at?: SetupStep,
): FlowState {
  const chosen = at === undefined ? -1 : FLOW_STEPS.indexOf(at)
  return { index: chosen >= 0 ? chosen : startIndex(completed, rerun) }
}

/** Moves never leave the first or last screen. */
export function reduceFlow(state: FlowState, action: FlowAction): FlowState {
  if (action === 'next') return { index: Math.min(state.index + 1, LAST) }
  if (action === 'back') return { index: Math.max(state.index - 1, 0) }
  const target = FLOW_STEPS.indexOf(action.goto)
  return target < 0 ? state : { index: target }
}

export const currentStep = (state: FlowState): SetupStep => FLOW_STEPS[state.index] ?? 'models'
export const isFirst = (state: FlowState): boolean => state.index === 0
export const isLastStep = (state: FlowState): boolean => state.index === LAST

export interface Dot {
  readonly step: SetupStep
  readonly status: 'current' | 'done' | 'todo'
}

/** One progress dot per step: the current one lit, finished ones filled. */
export function dotsFor(state: FlowState, completed: readonly SetupStep[]): readonly Dot[] {
  return FLOW_STEPS.map((step, index) => ({
    step,
    status: index === state.index ? 'current' : completed.includes(step) ? 'done' : 'todo',
  }))
}
