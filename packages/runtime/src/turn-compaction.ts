import { randomUUID } from 'node:crypto'
import { toIsoTimestamp, type ChatMessage, type ModelProvider } from '@sirus/contracts'
import {
  DEFAULT_COMPACTION,
  charsPerTokenEstimator,
  compactHistory,
  type ArchiveRecord,
  type CompactionConfig,
} from '@sirus/loop'
import type { RouterModel } from '@sirus/router'
import type { Assembly } from './assemble.js'
import type { SirusCoreConfig } from './config.js'
import type { Routing } from './routing.js'
import type { SessionNotes } from './session-memory.js'
import type { SessionRecord } from './session-store.js'
import type { SideChannel } from './side-channel.js'
import { createSummarizer } from './summarizer.js'
import type { TurnTarget } from './target.js'

/** What the loop adds to the system prompt that the runtime does not see, in tokens. */
const LOOP_PROMPT_TOKENS = 400

export interface CompactionSettings {
  readonly enabled: boolean
  readonly threshold: number
  readonly keepTurns: number
}

export function compactionSettings(config: SirusCoreConfig): CompactionSettings {
  const given = config.compaction
  return {
    enabled: given?.enabled ?? true,
    threshold: given?.threshold ?? DEFAULT_COMPACTION.threshold,
    keepTurns: given?.keepTurns ?? DEFAULT_COMPACTION.keepTurns,
  }
}

export interface TurnCompactionInput {
  readonly assembly: Pick<Assembly, 'provider' | 'clock' | 'trace'>
  readonly routing: Routing
  readonly settings: CompactionSettings
  /** Absent when there is no brain: the flush and the session note are skipped. */
  readonly notes: SessionNotes | undefined
  readonly turnId: string
  readonly session: SessionRecord
  readonly text: string
  readonly target: TurnTarget
  /** The skill prompt and the tool schemas as text: pinned, never compacted. */
  readonly pinnedText: string
  readonly side: SideChannel
  readonly signal: AbortSignal
}

/** The summary may use this much of the window, between 200 and 1000 tokens. */
function summaryTokens(numCtx: number): number {
  return Math.min(DEFAULT_COMPACTION.maxSummaryTokens, Math.max(200, Math.floor(numCtx * 0.12)))
}

function configFor(settings: CompactionSettings, numCtx: number): CompactionConfig {
  return {
    ...DEFAULT_COMPACTION,
    threshold: settings.threshold,
    keepTurns: settings.keepTurns,
    maxSummaryTokens: summaryTokens(numCtx),
  }
}

/**
 * The model that writes summaries: the small model that is already loaded, else the model this
 * turn runs on. Both are used at the context they are loaded with and a keep-alive that never
 * shortens theirs, so a summary never loads, reloads or unloads anything.
 */
function summarizerModel(input: TurnCompactionInput): () => Promise<RouterModel> {
  const { routing, target, signal } = input
  const provider: ModelProvider = input.assembly.provider
  return async () => {
    const view = await routing.view(signal).catch(() => undefined)
    const small = view === undefined ? undefined : routing.routerModel(view)
    if (small !== undefined) return small
    return {
      provider,
      model: target.info.name,
      numCtx: target.numCtx,
      ...(target.keepAlive === undefined ? {} : { keepAlive: target.keepAlive }),
      think: target.profile.thinking === 'none' ? 'omit' : false,
    }
  }
}

export interface TurnHistory {
  /** What the turn starts from, and what its exchange is added to when it is saved. */
  readonly history: readonly ChatMessage[]
  readonly compacted: boolean
  /** The session's breadcrumb nonce (made now if the session had none). */
  readonly nonce: string | undefined
  /** Tokens the system prompt, skill text and tool schemas take. */
  readonly pinnedTokens: number
  /** Notes the compaction in the brain; the turn calls it once its history is saved. */
  readonly afterCommit: () => Promise<void>
}

/**
 * Before the first model call of a turn: if the history and the new message would pass the
 * threshold of the window, condense old tool output and, if needed, summarize the middle of
 * the chat. Announces what it did as a `context.compacted` event. A failure leaves the history
 * as it was; the loop's own overflow handling then applies.
 */
export async function compactForTurn(input: TurnCompactionInput): Promise<TurnHistory> {
  const { session, target, settings } = input
  const estimate = charsPerTokenEstimator()
  const pinnedTokens = LOOP_PROMPT_TOKENS + estimate(input.pinnedText)
  const unchanged = {
    history: session.history,
    compacted: false,
    nonce: session.crumbNonce,
    pinnedTokens,
    afterCommit: () => Promise.resolve(),
  }
  if (!settings.enabled) return unchanged
  const nonce = session.crumbNonce ?? randomUUID()
  const archives: ArchiveRecord[] = []
  const summarizer = createSummarizer({ resolve: summarizerModel(input), signal: input.signal })
  const config = configFor(settings, target.numCtx)
  const result = await compactHistory(
    {
      sessionId: session.id,
      nonce,
      history: session.history.filter((message) => message.role !== 'system'),
      lastTurn: session.turnIds.length,
      pending: [{ role: 'user', content: input.text }],
      pinnedTokens,
      numCtx: target.numCtx,
      lastPrompt: session.lastPrompt,
      estimate,
      config,
    },
    {
      summarize: summarizer.summarize,
      chunkTokens: () => summarizer.chunkTokens(config.maxSummaryTokens),
      ...input.notes?.hooksFor(session),
      // Written to the brain only once the turn's history is saved.
      archived: (record) => {
        archives.push(record)
        return Promise.resolve()
      },
    },
  )
  const { report } = result
  if (report === undefined) return { ...unchanged, nonce }
  input.side.emit({ type: 'context.compacted', ...report })
  input.assembly.trace.write({
    ts: toIsoTimestamp(input.assembly.clock.now()),
    turnId: input.turnId,
    kind: 'guard',
    data: { kind: 'compaction', ...report },
  })
  const record = input.notes?.hooksFor(session)
  const afterCommit = async (): Promise<void> => {
    for (const archive of archives) await record?.archived?.(archive).catch(() => undefined)
  }
  return { history: result.history, compacted: true, nonce, pinnedTokens, afterCommit }
}

/**
 * The history for a model the turn switched to: as it was fitted when that model's window is at
 * least as big, else fitted again to the smaller window before the model is called.
 */
export async function historyFor(
  target: TurnTarget,
  fittedTo: number,
  history: readonly ChatMessage[],
  refit: (target: TurnTarget) => Promise<readonly ChatMessage[]>,
): Promise<readonly ChatMessage[]> {
  return target.numCtx < fittedTo ? refit(target) : history
}
