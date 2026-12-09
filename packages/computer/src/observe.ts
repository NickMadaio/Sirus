import type { ComputerRuntime } from './computer-runtime.js'
import type { AppRef } from './deny-list.js'
import { renderUpdate } from './observation-diff.js'
import {
  observationFromOcr,
  observationFromSnapshot,
  renderObservation,
  type Observation,
} from './observation.js'
import { chooseObservation } from './perception.js'

const MAX_NODES = 200

export interface Looked {
  readonly text: string
  readonly observation: Observation
}

/**
 * Take an accessibility snapshot of the frontmost app and render it, as a diff from the last
 * one for the same window. If the tree is thin (or the last action failed), add OCR too: the
 * perception order, cheapest first.
 */
export async function takeSnapshot(
  runtime: ComputerRuntime,
  app: AppRef,
  full: boolean,
): Promise<Looked> {
  const { deps, memory } = runtime
  const previous = full ? undefined : memory.get('ax')?.observation
  const snap = await deps.helper.call('snapshot', { maxNodes: MAX_NODES })
  const observation = observationFromSnapshot(app, snap)
  memory.record(observation, deps.clock.now())
  const body = renderUpdate(previous, observation)
  const choice = chooseObservation({
    observations: [observation],
    lastActionFailed: memory.lastActionFailed(),
    hasVision: deps.hasVision,
    groundingConfigured: false,
  })
  if (choice !== 'ocr') return { text: body, observation }
  const ocr = await readOcr(runtime, app)
  return { text: `${body}\n\n${ocr}`, observation }
}

/** OCR the screen and render the boxes as `(bN)` handles. Failures become a note. */
export async function readOcr(
  runtime: ComputerRuntime,
  app: AppRef,
  region?: readonly [number, number, number, number],
): Promise<string> {
  const { deps, memory } = runtime
  try {
    const result = await deps.helper.call(
      'ocr',
      region === undefined ? {} : { region: [...region] },
    )
    const observation = observationFromOcr(app, result.boxes)
    memory.record(observation, deps.clock.now())
    return `Text found by OCR (the accessibility tree was thin):\n${renderObservation(observation)}`
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return `OCR is not available: ${detail}`
  }
}
