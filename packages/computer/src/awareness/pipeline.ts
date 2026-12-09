import type { Clock } from '@sirus/contracts'
import { matchDenyList, type AppRef, type DenyList } from '../deny-list.js'
import { gatherCandidate, type GatherOptions } from './gather.js'
import { estimateTokens, hashText, windowKeyOf, type AwarenessMemory } from './memory.js'
import { scoreCandidate } from './scorer.js'
import type { AwarenessItem, RawScreen, RelevanceScorer, TaskContext } from './types.js'

export type AwarenessOutcome =
  | { readonly status: 'gated'; readonly reason: string }
  | { readonly status: 'empty' }
  | { readonly status: 'duplicate' }
  | { readonly status: 'dropped'; readonly reason: string }
  | { readonly status: 'kept'; readonly item: AwarenessItem }

export interface AwarenessDeps {
  readonly denyList: DenyList
  readonly scorer: RelevanceScorer
  readonly memory: AwarenessMemory
  readonly clock: Clock
  /** Reads text from the screen by OCR; called only when the tree is too thin. */
  readonly readOcr?: () => Promise<string>
  readonly gather?: GatherOptions
}

/**
 * The five steps: gate (deny list) -> gather -> rules -> score -> keep. Nothing is read or
 * stored for a denied app, score 0 stores nothing, and no image ever passes through here.
 */
export async function processScreen(
  screen: RawScreen,
  task: TaskContext,
  deps: AwarenessDeps,
): Promise<AwarenessOutcome> {
  const app: AppRef = screen.app
  const denied = matchDenyList(app, deps.denyList)
  if (denied !== undefined) return { status: 'gated', reason: denied.reason }

  const gatherOptions: GatherOptions = {
    ...deps.gather,
    ...(deps.readOcr === undefined ? {} : { readOcr: deps.readOcr }),
  }
  const candidate = await gatherCandidate(app, screen, gatherOptions)
  if (candidate.text === '') return { status: 'empty' }

  const textHash = hashText(`${candidate.windowTitle ?? ''}\n${candidate.text}`)
  if (deps.memory.hasText(textHash)) return { status: 'duplicate' }

  const result = await scoreCandidate(deps.scorer, task, candidate)
  if (result.score === 0) return { status: 'dropped', reason: result.reason }

  const item: AwarenessItem = {
    ...candidate,
    score: result.score as 1 | 2 | 3,
    reason: result.reason,
    capturedAt: deps.clock.now(),
    tokens: estimateTokens(candidate.text),
    textHash,
    windowKey: windowKeyOf(candidate.bundleId, candidate.windowTitle),
  }
  const kept = deps.memory.keep(item)
  return kept.includes(item) ? { status: 'kept', item } : { status: 'dropped', reason: 'no room' }
}
