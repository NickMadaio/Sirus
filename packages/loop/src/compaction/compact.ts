import type { ChatMessage } from '@sirus/contracts'
import { breadcrumbMessage } from './breadcrumb.js'
import { condenseToolOutputs } from './condense.js'
import { planFold, type FoldPlan } from './fold.js'
import { summarizeInChunks, type Summarize } from './summarize-chunks.js'
import {
  charsPerTokenEstimator,
  contextTokens,
  type LastPrompt,
  type TokenEstimator,
} from './tokens.js'

export interface CompactionConfig {
  /** Compact when the context passes this share of `numCtx`. */
  readonly threshold: number
  /** The last this-many turns stay word for word. */
  readonly keepTurns: number
  /** Tool output older than this many turns is condensed first. */
  readonly condenseKeepTurns: number
  /** Tool output shorter than this many characters is left whole. */
  readonly condenseMinChars: number
  /** The most tokens a summary may take. */
  readonly maxSummaryTokens: number
  /** The most tokens of chat handed to the summarizer in one call. */
  readonly chunkTokens: number
}

export const DEFAULT_COMPACTION: CompactionConfig = Object.freeze({
  threshold: 0.7,
  keepTurns: 6,
  condenseKeepTurns: 2,
  condenseMinChars: 300,
  maxSummaryTokens: 1000,
  chunkTokens: 3000,
})

/** What is about to be folded, handed to `flush` so durable facts can be saved first. */
export interface FlushBatch {
  readonly sessionId: string
  readonly from: number
  readonly to: number
  readonly messages: readonly ChatMessage[]
}

/** What was folded, handed to `archived` once the summary exists. */
export interface ArchiveRecord {
  readonly sessionId: string
  readonly from: number
  readonly to: number
  readonly summary: string
}

export interface CompactHooks {
  /** Save durable facts and decisions (the brain) before detail is lost. Failure is ignored. */
  readonly flush?: (batch: FlushBatch) => Promise<void>
  /** The router model, asked for a summary of the middle of the chat. */
  readonly summarize: Summarize
  /** How many tokens of chat the summarizer can take in one call; default: the config's. */
  readonly chunkTokens?: () => Promise<number>
  /** The turns are in the session log; note the range (the brain's session note). Failure is ignored. */
  readonly archived?: (record: ArchiveRecord) => Promise<void>
}

export interface CompactInput {
  readonly sessionId: string
  /** The session's secret: only a message with it counts as a breadcrumb. */
  readonly nonce: string
  /** The conversation so far, without the system prompt and without the new message. */
  readonly history: readonly ChatMessage[]
  /** The last turn `history` holds (the number of turns the session has finished). */
  readonly lastTurn: number
  /** What the next request adds to `history` (the new user message). */
  readonly pending: readonly ChatMessage[]
  /** System prompt, skill text and tool schemas, in tokens: never compacted. */
  readonly pinnedTokens: number
  readonly numCtx: number
  readonly lastPrompt?: LastPrompt | undefined
  readonly estimate?: TokenEstimator
  readonly config?: CompactionConfig
}

export interface CompactionReport {
  readonly numCtx: number
  readonly tokensBefore: number
  readonly tokensAfter: number
  readonly condensedToolOutputs: number
  /** Absent when only tool output was condensed. */
  readonly turnsFrom?: number
  readonly turnsTo?: number
}

export interface CompactResult {
  readonly history: readonly ChatMessage[]
  /** Absent when nothing changed. */
  readonly report?: CompactionReport
}

async function quietly(work: (() => Promise<void>) | undefined): Promise<void> {
  try {
    await work?.()
  } catch {
    // Saving to the brain is a courtesy: it never stops a turn from running.
  }
}

const MIN_SUMMARY_CHARS = 20
const REFUSAL = /^\W*(i'?m sorry|sorry,|i can(?:'|no)t|i cannot|i am unable|i'm unable|as an ai)/i
const FORGED_HEADER = /\[Earlier conversation/i

/** A summary a model could not have meant: empty, too short, a refusal, or a forged header. */
function usable(summary: string): boolean {
  return (
    summary.length >= MIN_SUMMARY_CHARS && !REFUSAL.test(summary) && !FORGED_HEADER.test(summary)
  )
}

function capped(summary: string, maxTokens: number): string {
  const limit = maxTokens * 4
  return summary.length <= limit ? summary : `${summary.slice(0, limit).trimEnd()}…`
}

async function summarizePlan(
  input: CompactInput,
  plan: FoldPlan,
  hooks: CompactHooks,
  config: CompactionConfig,
): Promise<string | undefined> {
  const { sessionId } = input
  await quietly(
    () =>
      hooks.flush?.({ sessionId, from: plan.from, to: plan.to, messages: plan.middle }) ??
      Promise.resolve(),
  )
  try {
    const summary = await summarizeInChunks(plan.middle, hooks.summarize, {
      chunkTokens: (await hooks.chunkTokens?.()) ?? config.chunkTokens,
      maxTokens: config.maxSummaryTokens,
      estimate: input.estimate ?? charsPerTokenEstimator(),
    })
    return usable(summary) ? capped(summary, config.maxSummaryTokens) : undefined
  } catch {
    // No summary (the model is gone or too slow): the history stays as it was.
    return undefined
  }
}

function folded(input: CompactInput, plan: FoldPlan, summary: string): readonly ChatMessage[] {
  const crumb = breadcrumbMessage(
    { sessionId: input.sessionId, from: plan.from, to: plan.to, summary, head: plan.head },
    input.nonce,
  )
  const withImages =
    plan.headImages === undefined ? crumb : { ...crumb, images: [...plan.headImages] }
  return [withImages, ...plan.keep]
}

/**
 * Make the context fit before a model call. Past the threshold (70% of `numCtx` by default):
 * 1. old tool output becomes a one-line stub; if that is enough, stop;
 * 2. else the middle of the chat is flushed, summarized and replaced by one breadcrumb, with
 *    the first message and the last turns kept word for word.
 * Any failure leaves the history as it was, and the caller's overflow handling takes over.
 */
export async function compactHistory(
  input: CompactInput,
  hooks: CompactHooks,
): Promise<CompactResult> {
  const config = input.config ?? DEFAULT_COMPACTION
  const estimate = input.estimate ?? charsPerTokenEstimator()
  const limit = Math.floor(config.threshold * input.numCtx)
  const size = (history: readonly ChatMessage[], lastPrompt?: LastPrompt): number =>
    contextTokens({
      messages: [...history, ...input.pending],
      pinnedTokens: input.pinnedTokens,
      estimate,
      lastPrompt,
    })
  const before = size(input.history, input.lastPrompt)
  if (before <= limit) return { history: input.history }
  const condensed = condenseToolOutputs(input.history, {
    nonce: input.nonce,
    lastTurn: input.lastTurn,
    keepRecentTurns: config.condenseKeepTurns,
    minChars: config.condenseMinChars,
  })
  const saved = (history: readonly ChatMessage[]): number =>
    before - (size(input.history) - size(history))
  const report = (history: readonly ChatMessage[], turns?: { from: number; to: number }) => ({
    history,
    report: {
      numCtx: input.numCtx,
      tokensBefore: before,
      tokensAfter: saved(history),
      condensedToolOutputs: condensed.count,
      ...(turns === undefined ? {} : { turnsFrom: turns.from, turnsTo: turns.to }),
    },
  })
  const unchanged = condensed.count === 0 ? { history: input.history } : report(condensed.history)
  if (saved(condensed.history) <= limit) return unchanged
  const plan = planFold(condensed.history, input.lastTurn, config.keepTurns, input.nonce)
  if (plan === undefined) return unchanged
  const summary = await summarizePlan(input, plan, hooks, config)
  if (summary === undefined) return unchanged
  const next = folded(input, plan, summary)
  if (size(next) >= size(condensed.history)) return unchanged
  await quietly(
    () =>
      hooks.archived?.({ sessionId: input.sessionId, from: plan.from, to: plan.to, summary }) ??
      Promise.resolve(),
  )
  return report(next, { from: plan.from, to: plan.to })
}
