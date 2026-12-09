import type { ProbeContext } from '../chat-outcome.js'
import { ask } from '../chat-outcome.js'
import { filler } from '../haystack.js'
import { promptTokensPerSecond, result, round, tokensPerSecond, user } from './helpers.js'

/** Provisional (R1 section 6): below this the model is marked too slow. */
export const MIN_TOKENS_PER_SEC = 3
/** Provisional (R1 section 6): a load slower than this fails T0. */
export const MAX_LOAD_MS = 120_000

const GEN_PROMPT = 'Count from 1 to 60, one number per line, with no other text.'

/** T0: load time and warm generation and prompt speeds. Records, and flags a model that is too slow. */
export async function runT0(ctx: ProbeContext) {
  const gen = await ask(ctx, { messages: [user(GEN_PROMPT)], think: false })
  const prompt = await ask(ctx, {
    messages: [user(`${filler(2400, `t0-${ctx.clock.now()}`)}\n\nReply with the single word OK.`)],
    think: false,
  })
  const tokensPerSec = tokensPerSecond(gen.stats)
  const loadMs = gen.stats?.loadDurationMs ?? 0
  const tooSlow = tokensPerSec > 0 && tokensPerSec < MIN_TOKENS_PER_SEC
  const measure = {
    coldLoadSec: round(loadMs / 1000, 3),
    tokensPerSec: round(tokensPerSec, 1),
    promptTokensPerSec: round(promptTokensPerSecond(prompt.stats), 0),
    evalTokens: gen.stats?.evalTokens ?? 0,
    tooSlow,
  }
  const notes = [
    ...(gen.error ? [`generation failed: ${gen.error}`] : []),
    ...(tokensPerSec === 0 && !gen.error ? ['runtime reported no timing; speed unknown'] : []),
    'Load time is cold only if the model was not already resident.',
  ]
  return result(
    'T0',
    'load and speed',
    gen.error === undefined && !tooSlow && loadMs < MAX_LOAD_MS,
    measure,
    notes,
  )
}
