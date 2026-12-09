import { ask, type ProbeContext } from '../chat-outcome.js'
import { pickTools } from '../fake-tools.js'
import { lowerString, result, toolExchange, user } from './helpers.js'

const QUESTION =
  'Look up the price of a widget, then convert that price from USD to EUR using the exchange tool.'
const PRICE = 12.5

/**
 * T5: a dependent pair. The second call needs the first call's result as an
 * argument, so the model must not fire both at once. Per S1 section 6 it fails
 * only when a dependent call is fired in the same message or the second call is
 * wrong. Answering the conversion directly (skipping the trivial tool) is fine.
 */
export async function runT5(ctx: ProbeContext) {
  const tools = pickTools('lookup_price', 'convert_currency')
  const first = await ask(ctx, { messages: [user(QUESTION)], tools, think: false })
  const lookup = first.calls.find((c) => c.name === 'lookup_price')
  const firedBoth = first.calls.length > 1 || first.calls.some((c) => c.name === 'convert_currency')
  if (!lookup || firedBoth) {
    return result('T5', 'dependent sequence', false, { firedBoth, firstCalls: first.calls.length })
  }
  const fed = [user(QUESTION), ...toolExchange(lookup, { product: 'widget', price_usd: PRICE })]
  const second = await ask(ctx, { messages: fed, tools, think: false })
  const next = second.calls[0]
  const skipped = next === undefined && second.error === undefined && /\d/.test(second.content)
  const ok =
    skipped ||
    (next?.name === 'convert_currency' &&
      Number(next.arguments.amount) === PRICE &&
      lowerString(next.arguments.from) === 'usd' &&
      lowerString(next.arguments.to) === 'eur')
  return result('T5', 'dependent sequence', ok, {
    firedBoth,
    firstCalls: first.calls.length,
    usedResult: ok && !skipped,
    skippedTrivialTool: skipped,
  })
}
