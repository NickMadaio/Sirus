import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Ask } from './ask.js'
import { createFixedClock } from './clock.js'
import { createSequentialIdGen } from './id-gen.js'
import type { ModelProvider } from './model-provider.js'
import { sampleProfile } from './testing.js'
import type { RunTurn, TurnDeps } from './run-turn.js'
import { createToolRegistry } from './tool-registry.js'
import { createMemoryTraceSink } from './trace.js'
import { createEventSequencer } from './turn-event-sequencer.js'
import type { TurnEvent } from './turn-event.js'
import { TurnInputSchema } from './turn-input.js'
import { checkTurnStream } from './turn-stream.js'

const provider: ModelProvider = {
  id: 'fake',
  kind: 'ollama',
  chat: async function* () {
    yield await Promise.resolve({ type: 'content' as const, delta: 'Hello.' })
  },
  listModels: () => Promise.resolve([]),
  loadedModels: () => Promise.resolve([]),
  showModel: () => Promise.reject(new Error('unused')),
}

const ask: Ask = () => Promise.reject(new Error('unused'))

/** The smallest loop that honours the contract: answer once, then finish. */
const echoTurn: RunTurn = async function* (input, deps) {
  const stamp = createEventSequencer({ turnId: input.turnId, clock: deps.clock })
  yield stamp({ type: 'turn.started', mode: input.mode, model: input.model, text: input.text })
  const request = { model: input.model.name, messages: [...input.history], numCtx: 32768 }
  let text = ''
  for await (const chunk of deps.provider.chat(request, deps.signal)) {
    if (chunk.type === 'content') text += chunk.delta
  }
  const result = {
    summary: text,
    artifactIds: [],
    sources: [],
    assumptions: [],
    couldNotDo: [],
    ending: 'answered' as const,
    stats: { steps: 0, toolCalls: 0, repairs: 0, promptTokens: 0, evalTokens: 0, durationMs: 0 },
  }
  yield stamp({ type: 'final', result })
  yield stamp({ type: 'turn.state', state: 'done' })
}

describe('RunTurn', () => {
  it('can be implemented against TurnDeps and yields a valid stream', async () => {
    const deps: TurnDeps = {
      provider,
      tools: createToolRegistry([]),
      profile: sampleProfile(),
      trace: createMemoryTraceSink(),
      clock: createFixedClock(0, 1),
      idGen: createSequentialIdGen(),
      ask,
      signal: new AbortController().signal,
    }
    const input = TurnInputSchema.parse({
      turnId: 'turn_1',
      mode: 'chat',
      cwd: '/work',
      model: { provider: 'fake', name: 'example:9b' },
      history: [{ role: 'user', content: 'hi' }],
      text: 'hi',
    })
    const events: TurnEvent[] = []
    for await (const event of echoTurn(input, deps)) events.push(event)
    expect(checkTurnStream(events)).toEqual([])
    expect(events.map((event) => event.type)).toEqual(['turn.started', 'final', 'turn.state'])
  })

  it('declares optional policy and inbox hooks', () => {
    expectTypeOf<TurnDeps['policy']>().toExtend<object | undefined>()
    expectTypeOf<TurnDeps['inbox']>().toExtend<object | undefined>()
  })
})
