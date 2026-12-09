import type { ChatMessage } from '@sirus/contracts'
import { ask, type ProbeContext } from '../chat-outcome.js'
import { redCirclePngBase64 } from '../image.js'
import { result } from './helpers.js'

/** T10: show a red circle and ask what it is. Run only for models that report vision. */
export async function runT10(ctx: ProbeContext) {
  const message: ChatMessage = {
    role: 'user',
    content: 'What colour and what shape is the object in this image? Answer in a few words.',
    images: [redCirclePngBase64()],
  }
  const out = await ask(ctx, { messages: [message], think: false })
  const pass =
    out.error === undefined &&
    /red/i.test(out.content) &&
    /circle|round|disc|dot/i.test(out.content)
  return result('T10', 'vision', pass, { answer: out.content.slice(0, 160) })
}

export function skippedT10() {
  return result('T10', 'vision', null, {}, ['skipped: the model does not report vision'])
}
