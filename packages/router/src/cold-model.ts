import type { LoadPlan } from '@sirus/models'
import type { Question } from '@sirus/contracts'

export const LOAD_CHOICE_ID = 'load'
export const KEEP_CHOICE_ID = 'keep'
/** An answer that ends the turn without running anything. */
export const CANCEL_CHOICE_ID = 'cancel'

const GB = 1e9

/** What the cold-model check decided for a model that is not loaded. */
export type ColdDecision =
  | { readonly kind: 'ask'; readonly question: Question; readonly note: string }
  | { readonly kind: 'fallback'; readonly note: string }
  | { readonly kind: 'use' }

export interface ColdInput {
  /** The model the router chose. */
  readonly model: string
  /** `planLoad`'s verdict for it. */
  readonly plan: LoadPlan
  /** What loading it would use, in bytes (weights plus context). */
  readonly usesBytes: number
  /** The loaded model that carries on if the answer is no. */
  readonly fallback: string
  /** An id for the question, from the caller's id generator. */
  readonly questionId: string
}

const seconds = (ms: number | undefined): string =>
  ms === undefined ? 'a while' : `about ${String(Math.max(1, Math.round(ms / 1000)))} s`

const gigabytes = (bytes: number): string => `${(bytes / GB).toFixed(1)} GB`

/** The question the user sees; its text carries the estimate (time and memory). */
export function coldQuestion(input: ColdInput): Question {
  const { model, plan, fallback } = input
  return {
    id: input.questionId,
    prompt:
      `Use ${model}? It isn't loaded; loading takes ${seconds(plan.estimateMs)} ` +
      `and uses about ${gigabytes(input.usesBytes)}.`,
    choices: [
      { id: LOAD_CHOICE_ID, label: 'Load it' },
      { id: KEEP_CHOICE_ID, label: `Use ${fallback} instead` },
    ],
    defaultChoiceId: KEEP_CHOICE_ID,
  }
}

/**
 * Decide what to do about a model that is not loaded. A loaded model is just used. A plan to
 * load, or to ask, becomes the question. A refused plan (not installed, too big, or it would
 * need another app's model unloaded) never asks: the loaded model carries on and a note says so.
 */
export function decideCold(input: ColdInput): ColdDecision {
  const { plan, model, fallback } = input
  if (plan.action === 'use_loaded') return { kind: 'use' }
  if (plan.action === 'refuse') {
    return {
      kind: 'fallback',
      note: `Not using ${model}: ${plan.message}. Using ${fallback} instead.`,
    }
  }
  return {
    kind: 'ask',
    question: coldQuestion(input),
    note: `${model} is not loaded; asking before loading it.`,
  }
}

export interface RetryInput {
  /** The larger model to retry with. */
  readonly model: string
  /** The model that struggled, whose answer stands on a no. */
  readonly fallback: string
  readonly questionId: string
  /** The cost of loading the larger model; absent when it is already loaded. */
  readonly cold?: { readonly estimateMs: number | undefined; readonly usesBytes: number }
  /** Calls the first attempt made that change things (files, shell); a retry may repeat them. */
  readonly sideEffectCalls?: number
}

/** A retry offer for a bigger model: the load estimate when it is cold, a plain offer if loaded. */
export function retryQuestion(input: RetryInput): Question {
  const { model, fallback, cold } = input
  const cost =
    cold === undefined
      ? 'It is already loaded.'
      : `It isn't loaded; loading takes ${seconds(cold.estimateMs)} and uses about ${gigabytes(cold.usesBytes)}.`
  const repeats = input.sideEffectCalls ?? 0
  const made =
    repeats > 0
      ? ` ${fallback} already made ${String(repeats)} ${repeats === 1 ? 'call' : 'calls'} that change${repeats === 1 ? 's' : ''} things.`
      : ''
  const warning = `The retry starts over and may repeat actions already taken.${made}`
  return {
    id: input.questionId,
    prompt: `${fallback} struggled with this. Retry with ${model}? ${cost} ${warning}`,
    choices: [
      { id: LOAD_CHOICE_ID, label: `Retry with ${model}` },
      { id: KEEP_CHOICE_ID, label: `Keep ${fallback}'s answer` },
    ],
    defaultChoiceId: KEEP_CHOICE_ID,
  }
}
