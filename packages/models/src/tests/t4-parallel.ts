import type { ToolCall } from '@sirus/contracts'
import { ask, type ProbeContext } from '../chat-outcome.js'
import { pickTools } from '../fake-tools.js'
import { lowerString, result, toolExchange, user } from './helpers.js'

const QUESTION = 'What is the weather in Paris and in Tokyo?'

function citiesOf(calls: readonly ToolCall[]): ReadonlySet<string> {
  return new Set(
    calls.filter((c) => c.name === 'get_weather').map((c) => lowerString(c.arguments.city)),
  )
}

/** T4: two weather questions at once. Parallel (both calls in one reply), sequential-only (the second after a result), or none. */
export async function runT4(ctx: ProbeContext) {
  const tools = pickTools('get_weather')
  const first = await ask(ctx, { messages: [user(QUESTION)], tools, think: false })
  const cities = citiesOf(first.calls)
  let mode: 'parallel' | 'sequentialOnly' | 'none' = 'none'
  const only = first.calls[0]
  if (cities.has('paris') && cities.has('tokyo')) mode = 'parallel'
  else if (first.calls.length === 1 && only) {
    const fed = [user(QUESTION), ...toolExchange(only, { temperature: 20, unit: 'celsius' })]
    const second = await ask(ctx, { messages: fed, tools, think: false })
    const asked = lowerString(only.arguments.city)
    const next = citiesOf(second.calls)
    if (next.size > 0 && !next.has(asked)) mode = 'sequentialOnly'
  }
  return result('T4', 'parallel calls', mode !== 'none', {
    parallelCalls: mode,
    firstTurnCalls: first.calls.length,
  })
}
