import { SirusError } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { say } from './fake-provider.testing.js'
import { createHarness, finalOf } from './harness.testing.js'

const OLLAMA_TEXT =
  'the prompt is longer than the context length currently available to the model; ' +
  'shorten the prompt, adjust the context length in settings, or use a model with a longer context length'

const overflow = new SirusError('context_overflow', OLLAMA_TEXT, { details: { status: 500 } })

describe("Ollama's context error", () => {
  it('becomes a plain message that names the model and its context', async () => {
    const harness = createHarness({
      script: [{ fail: overflow }, say('never')],
      options: { numCtx: 4096 },
    })
    const events = await harness.run()
    const error = events.find((event) => event.type === 'error')
    expect(error).toMatchObject({ type: 'error', error: { code: 'context_overflow' } })
    const message = error?.type === 'error' ? error.error.message : ''
    expect(message).toContain('fake:1b')
    expect(message).toContain('4,096')
    expect(message).toMatch(/Suggested models/)
    expect(message).not.toContain('shorten the prompt')
    expect(finalOf(events).summary).toContain('fake:1b')
  })

  it('does not blame the chat when it is the first message, and keeps the runtime text as detail', async () => {
    const harness = createHarness({ script: [{ fail: overflow }], options: { numCtx: 4096 } })
    const events = await harness.run()
    const error = events.find((event) => event.type === 'error')
    const data = error?.type === 'error' ? error.error : undefined
    expect(data?.message).not.toMatch(/chat is too long/i)
    expect(data?.details).toMatchObject({ model: 'fake:1b', numCtx: 4096, firstMessage: true })
    expect(JSON.stringify(data?.details)).toContain('longer than the context length')
  })
})
