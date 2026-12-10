import type { ChatMessage, LoadedModel } from '@sirus/contracts'
import { charsPerTokenEstimator, messagesTokens } from '@sirus/loop'

/** Room kept for the model's reply (and a tool call's arguments) on top of the prompt. */
export const REPLY_RESERVE_TOKENS = 1024

/** The smallest window worth reloading a model to: below it an agent turn runs out of room. */
const RELOAD_STEP_FLOOR = 16_384

/** No reload is ever offered above this window. */
const MAX_RELOAD = 262_144

const estimate = charsPerTokenEstimator()

export interface PromptParts {
  /** The skill prompt and the tool schemas: pinned in every request. */
  readonly pinnedTokens: number
  readonly history: readonly ChatMessage[]
  /** The message that starts the turn. */
  readonly text: string
}

/**
 * The most of a window that carried-over history may take: the loop trims (or compaction
 * summarizes) it to fit, so it can never be what makes a window too small on its own.
 */
const HISTORY_SHARE = 0.5

/**
 * The context a turn needs before its first request in a window of `numCtx` tokens: the
 * instructions and tools, the new message, the history (as much as would be kept in that window)
 * and room to answer.
 */
export function neededContext(parts: PromptParts, numCtx: number): number {
  const history = Math.min(
    messagesTokens(parts.history, estimate),
    Math.floor(numCtx * HISTORY_SHARE),
  )
  return parts.pinnedTokens + estimate(parts.text) + history + REPLY_RESERVE_TOKENS
}

/**
 * Whether a window holds the turn. History is trimmed or summarized to fit, so only the fixed
 * part (instructions, tools, the new message and the reply reserve) can make a window too small.
 */
export const holdsTurn = (parts: PromptParts, numCtx: number): boolean =>
  numCtx >= parts.pinnedTokens + estimate(parts.text) + REPLY_RESERVE_TOKENS

export interface ChosenContext {
  readonly name: string
  /** The context it will run with (what it is loaded at, or would be loaded at). */
  readonly numCtx: number
  /** What it was trained for; the most any load can give it. */
  readonly maxContext: number | undefined
}

export interface AdviceInput {
  readonly parts: PromptParts
  readonly chosen: ChosenContext
  /** What is in memory now (chat models only are used; see `isChat`). */
  readonly loaded: readonly LoadedModel[]
  /** The models SIRUS itself loaded. */
  readonly owned: ReadonlySet<string>
  readonly isChat: (name: string) => boolean
}

export type ContextAdvice =
  | { readonly kind: 'fits' }
  | { readonly kind: 'use_other'; readonly model: string; readonly numCtx: number }
  | { readonly kind: 'reload'; readonly model: string; readonly numCtx: number }
  | { readonly kind: 'explain'; readonly message: string }

const thousands = (n: number): string => n.toLocaleString('en-US')

/** The plain-words refusal: which model, how much context it has, what the turn needs. */
export function tooSmallMessage(input: {
  readonly model: string
  readonly have: number
  readonly needed: number
  readonly why?: string
}): string {
  const why = input.why === undefined ? '' : ` ${input.why}`
  return (
    `${input.model} has room for ${thousands(input.have)} tokens of context, but this turn needs ` +
    `about ${thousands(input.needed)} (the instructions, the tools and your chat).${why} ` +
    'Pick a model with a longer context, or get one from Suggested models in Settings › Models.'
  )
}

/** The window to reload at: the next power of two that holds the turn, never above the model's own. */
function reloadContext(parts: PromptParts, maxContext: number | undefined): number | undefined {
  let ctx = RELOAD_STEP_FLOOR
  while (!holdsTurn(parts, ctx) && ctx < MAX_RELOAD) ctx *= 2
  const wanted = maxContext === undefined ? ctx : Math.min(ctx, maxContext)
  return holdsTurn(parts, wanted) ? wanted : undefined
}

/**
 * What to do when a turn would not fit the chosen model's context: another loaded model that
 * does, else a reload at a larger window (only for a model SIRUS owns), else an explanation.
 * Nothing here loads or unloads; the caller asks first.
 */
export function contextAdvice(input: AdviceInput): ContextAdvice {
  const { parts, chosen } = input
  if (holdsTurn(parts, chosen.numCtx)) return { kind: 'fits' }
  const needed = neededContext(parts, chosen.numCtx)
  const other = input.loaded
    .filter(
      (m) => m.name !== chosen.name && input.isChat(m.name) && holdsTurn(parts, m.contextLength),
    )
    .sort((a, b) => a.sizeBytes - b.sizeBytes)[0]
  if (other !== undefined) {
    return { kind: 'use_other', model: other.name, numCtx: other.contextLength }
  }
  const bigger = reloadContext(parts, chosen.maxContext)
  if (bigger === undefined) {
    const why = `It was trained for only ${thousands(chosen.maxContext ?? 0)}, so no setting gives it more.`
    return {
      kind: 'explain',
      message: tooSmallMessage({ model: chosen.name, have: chosen.numCtx, needed, why }),
    }
  }
  if (input.owned.has(chosen.name)) {
    return { kind: 'reload', model: chosen.name, numCtx: bigger }
  }
  const why =
    'It was loaded by another app, and SIRUS will not reload or unload another app’s model.'
  return {
    kind: 'explain',
    message: tooSmallMessage({ model: chosen.name, have: chosen.numCtx, needed, why }),
  }
}
