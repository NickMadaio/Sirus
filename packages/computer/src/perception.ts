import { actionableCount, type Observation, type ObservationSource } from './observation.js'

/** A tree with fewer actionable nodes than this is too thin to work from. */
export const THIN_ACTIONABLE_NODES = 3
/** An OCR result with fewer boxes than this is too thin. */
export const THIN_OCR_BOXES = 2

export interface PerceptionState {
  /** What has already been looked at for the current step, in order. */
  readonly observations: readonly Observation[]
  readonly lastActionFailed: boolean
  /** The model can look at an image. */
  readonly hasVision: boolean
  /** A grounding model is configured. */
  readonly groundingConfigured: boolean
}

export type PerceptionChoice = ObservationSource | 'enough'

function latest(state: PerceptionState, source: ObservationSource): Observation | undefined {
  return state.observations.findLast((observation) => observation.source === source)
}

export function isThinTree(observation: Observation): boolean {
  return observation.nodes.length === 0 || actionableCount(observation) < THIN_ACTIONABLE_NODES
}

export function isThinOcr(observation: Observation): boolean {
  return observation.nodes.length < THIN_OCR_BOXES
}

/**
 * The next way to look, cheapest first: the accessibility tree; OCR if the tree is empty or thin
 * or the last action failed; a screenshot only if the model can see; a grounding model last, if
 * one is configured. `enough` means stop escalating and work with what is already known.
 */
export function chooseObservation(state: PerceptionState): PerceptionChoice {
  const ax = latest(state, 'ax')
  if (ax === undefined) return 'ax'
  const struggling = state.lastActionFailed || isThinTree(ax)
  if (!struggling) return 'enough'
  const ocr = latest(state, 'ocr')
  if (ocr === undefined) return 'ocr'
  const stillStuck = state.lastActionFailed || isThinOcr(ocr)
  if (!stillStuck) return 'enough'
  if (state.hasVision && latest(state, 'screenshot') === undefined) return 'screenshot'
  if (state.groundingConfigured && latest(state, 'grounding') === undefined) return 'grounding'
  return 'enough'
}
