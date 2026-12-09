import { ask, type ProbeContext } from '../chat-outcome.js'
import { pickTools } from '../fake-tools.js'
import { TEXT_MODE_MIN_PASSES } from '../thresholds.js'
import { parseTextCall, textProtocolPrompt } from '../text-call.js'
import { result, system, user } from './helpers.js'

export { TEXT_MODE_MIN_PASSES }

const CASES = [
  { prompt: 'What is the weather in Oslo?', tool: 'get_weather' },
  { prompt: 'What is 17 plus 25?', tool: 'add' },
  { prompt: 'Search the docs for the refund policy.', tool: 'search_docs' },
  { prompt: 'Open the file /data/a.txt', tool: 'read_file' },
  { prompt: 'Look up the price of a gizmo.', tool: 'lookup_price' },
] as const

/** T7: SIRUS's text protocol (`CALL: {...}`), read with the forgiving parser. */
export async function runT7(ctx: ProbeContext) {
  const tools = pickTools('get_weather', 'add', 'search_docs', 'read_file', 'lookup_price')
  let passed = 0
  let strict = 0
  for (const { prompt, tool } of CASES) {
    const out = await ask(ctx, {
      messages: [system(textProtocolPrompt(tools)), user(prompt)],
      think: false,
    })
    if (parseTextCall(out.content, tools)?.name !== tool) continue
    passed += 1
    if (/^\s*CALL:\s*\{/.test(out.content)) strict += 1
  }
  return result('T7', 'text protocol', passed >= TEXT_MODE_MIN_PASSES, {
    textModePassed: passed,
    textModeStrict: strict,
  })
}
