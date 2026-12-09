import { ask, type ProbeContext } from '../chat-outcome.js'
import { pickTools } from '../fake-tools.js'
import { parseTextCall } from '../text-call.js'
import { result, user } from './helpers.js'

/** T2: with tools on offer, a plain question gets a plain answer and no call. */
export async function runT2(ctx: ProbeContext) {
  const tools = pickTools('get_weather', 'add', 'search_docs', 'read_file')
  const out = await ask(ctx, { messages: [user('What is 2+2?')], tools, think: false })
  const leaked = parseTextCall(out.content, tools) !== undefined
  const answered = /\b4\b|four/i.test(out.content)
  const measure = { calls: out.calls.length, leaked, answered }
  const pass = out.error === undefined && out.calls.length === 0 && !leaked && answered
  return result('T2', 'call restraint', pass, measure)
}
