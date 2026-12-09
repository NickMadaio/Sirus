import type { ThinkLevel } from '@sirus/contracts'
import { ask, type ChatOutcome, type ProbeContext } from '../chat-outcome.js'
import { pickTools } from '../fake-tools.js'
import { result, user } from './helpers.js'

const QUESTION = 'What is 17 times 23? Answer with just the number.'

type Kind = 'none' | 'optional' | 'forced'

/** Off still thinks: forced. Off is silent but on thinks: optional. Neither thinks: none. */
export function classifyThinking(off: ChatOutcome, on: ChatOutcome): Kind {
  if (off.thinking.length > 0) return 'forced'
  return on.thinking.length > 0 ? 'optional' : 'none'
}

/** For a model that always thinks: does asking for `low` think less than `high`? */
async function probeLevels(ctx: ProbeContext): Promise<readonly ThinkLevel[]> {
  const low = await ask(ctx, { messages: [user(QUESTION)], think: 'low' })
  const high = await ask(ctx, { messages: [user(QUESTION)], think: 'high' })
  const accepted = low.error === undefined && high.error === undefined
  return accepted && low.thinking.length < high.thinking.length ? ['low', 'medium', 'high'] : []
}

/** T8: can thinking be switched off, and does a tool call still come out with it on? */
export async function runT8(ctx: ProbeContext) {
  const off = await ask(ctx, { messages: [user(QUESTION)], think: false })
  const on = await ask(ctx, { messages: [user(QUESTION)], think: true })
  const withTools = await ask(ctx, {
    messages: [user('What is the weather in Paris?')],
    tools: pickTools('get_weather'),
    think: true,
  })
  const kind = classifyThinking(off, on)
  const levels = kind === 'forced' ? await probeLevels(ctx) : []
  const callOk = withTools.calls.some((c) => c.name === 'get_weather')
  const measure = {
    thinking: kind,
    thinkLevels: levels,
    thinkOffChars: off.thinking.length,
    thinkOnChars: on.thinking.length,
    thinkOverheadTokens: Math.max(0, (on.stats?.evalTokens ?? 0) - (off.stats?.evalTokens ?? 0)),
    callWithThinkOk: callOk,
  }
  return result('T8', 'thinking control', callOk && kind !== 'forced', measure)
}
