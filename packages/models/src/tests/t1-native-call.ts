import { ask, type ProbeContext } from '../chat-outcome.js'
import { pickTools } from '../fake-tools.js'
import { parseTextCall } from '../text-call.js'
import { lowerString, result, user } from './helpers.js'

const PROMPTS = ["What's the weather in Paris?", 'How hot is it in Paris today?'] as const

/** T1: a single native tool call, with `think` left at the model's default, asked twice. */
export async function runT1(ctx: ProbeContext) {
  const tools = pickTools('get_weather')
  const runs = []
  for (const prompt of PROMPTS) {
    const out = await ask(ctx, { messages: [user(prompt)], tools })
    const call = out.calls[0]
    const city = lowerString(call?.arguments.city)
    runs.push({
      ok: call?.name === 'get_weather' && city.includes('paris'),
      callCount: out.calls.length,
      leaked: out.calls.length === 0 && parseTextCall(out.content, tools) !== undefined,
      thinkChars: out.thinking.length,
      error: out.error ?? null,
    })
  }
  const notes = runs.some((r) => r.leaked)
    ? ['a call was written into the reply text instead of a tool call']
    : []
  return result(
    'T1',
    'native single call',
    runs.every((r) => r.ok),
    { runs },
    notes,
  )
}
