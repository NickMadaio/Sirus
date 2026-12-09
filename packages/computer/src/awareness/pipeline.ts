import type { Clock } from '@sirus/contracts'
import { denyReason, type AppRef, type DenyList } from '../deny-list.js'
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
  /**
   * Looks up the frontmost app again. When given, it is checked after reading (OCR can take a
   * while); if another app, or a denied one, is now in front, nothing is kept.
   */
  readonly frontmost?: () => Promise<AppRef>
  readonly gather?: GatherOptions
}

/** Why the screen just read can no longer be trusted, or undefined when the same app is in front. */
async function frontmostChanged(app: AppRef, deps: AwarenessDeps): Promise<string | undefined> {
  if (deps.frontmost === undefined) return undefined
  const now = await deps.frontmost().catch(() => undefined)
  if (now === undefined) return 'could not confirm which app is in front'
  const denied = denyReason(now, deps.denyList)
  if (denied !== undefined) return denied.reason
  const same = now.bundleId === app.bundleId && (app.pid === undefined || now.pid === app.pid)
  return same ? undefined : 'the frontmost app changed while reading'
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
  const denied = denyReason(app, deps.denyList)
  if (denied !== undefined) return { status: 'gated', reason: denied.reason }

  const gatherOptions: GatherOptions = {
    ...deps.gather,
    ...(deps.readOcr === undefined ? {} : { readOcr: deps.readOcr }),
  }
  const candidate = await gatherCandidate(app, screen, gatherOptions)
  const moved = await frontmostChanged(app, deps)
  if (moved !== undefined) return { status: 'gated', reason: moved }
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
