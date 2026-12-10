import type { Ask, AskRequest, AskResponse, TurnEvent } from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'
import { PROBE_VERSION, createOwnership, createProfileStore } from '@sirus/models'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadedModel, modelInfo } from './testing/models.js'
import { collect, createTestCore, finalOf, say, type TestCoreOptions } from './testing/harness.js'

const SMALL = modelInfo('m:4b')
const BIG = modelInfo('big:27b', { digest: 'sha256-big', parameterSize: '27B', sizeBytes: 17e9 })

const answerWith =
  (choiceId: string, seen: AskRequest[] = []): Ask =>
  (request): Promise<AskResponse> => {
    seen.push(request)
    if (request.kind !== 'question') throw new Error('unexpected approval')
    return Promise.resolve({
      kind: 'answer',
      answer: { questionId: request.question.id, choiceId, source: 'user' },
    })
  }

/** An ownership that says SIRUS loaded exactly these models. */
const owning = (...names: string[]) => ({
  ...createOwnership(),
  ownedNames: () => new Set(names),
})

async function start(options: Partial<TestCoreOptions>, turn: Record<string, unknown> = {}) {
  const t = await createTestCore({ script: [say('Done.')], ...options })
  const session = await t.core.sessions.create()
  const started = await t.core.startTurn(session.id, { text: 'hi there', model: 'm:4b', ...turn })
  const events: readonly TurnEvent[] = await collect(started.events)
  return { t, started, events }
}

const modelsCalled = (t: Awaited<ReturnType<typeof start>>['t']) =>
  t.provider.requests().map((request) => request.model)

describe('a turn whose window cannot hold its prompt', () => {
  it('prefers another loaded model that fits, and says so, when the user did not name one', async () => {
    const { t, started, events } = await start(
      {
        models: [SMALL, BIG],
        loaded: [loadedModel('m:4b', 1024), loadedModel('big:27b', 32_768)],
        config: { defaultModel: 'm:4b' },
      },
      { model: undefined },
    )
    expect(new Set(modelsCalled(t))).toEqual(new Set(['big:27b']))
    expect(started.model.name).toBe('big:27b')
    const notes = events.flatMap((e) => (e.type === 'progress.note' ? [e.text] : []))
    expect(notes.join('\n')).toMatch(/m:4b has room for 1,024 tokens.*Using big:27b/)
  })

  it('never swaps a model the user named: it explains and points to the one with room', async () => {
    const t = await createTestCore({
      script: [say('never')],
      models: [SMALL, BIG],
      loaded: [loadedModel('m:4b', 1024), loadedModel('big:27b', 32_768)],
    })
    const session = await t.core.sessions.create()
    await expect(t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })).rejects.toMatchObject(
      {
        code: 'context_overflow',
        message: expect.stringMatching(/m:4b has room for 1,024.*big:27b/s) as unknown,
      },
    )
    expect(t.provider.requests()).toHaveLength(0)
  })

  it('loads a model that is not loaded yet at a larger window, never blaming another app', async () => {
    const { t, events } = await start(
      { loaded: [], config: { allowColdLoad: true } },
      { numCtx: 1024 },
    )
    expect(t.provider.requests()[0]).toMatchObject({ model: 'm:4b', numCtx: 16_384 })
    expect(finalOf(events).ending).toBe('answered')
  })

  it('holds the guard when compaction is off', async () => {
    const t = await createTestCore({
      script: [say('never')],
      loaded: [loadedModel('m:4b', 1024)],
      config: { compaction: { enabled: false } },
    })
    const session = await t.core.sessions.create()
    await expect(t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })).rejects.toMatchObject(
      { code: 'context_overflow' },
    )
    expect(t.provider.requests()).toHaveLength(0)
  })

  it('records no pending load when the guard refuses the turn', async () => {
    const ownership = createOwnership()
    const t = await createTestCore({
      script: [say('never')],
      loaded: [],
      config: { allowColdLoad: true },
      maxContexts: { 'm:4b': 1024 },
      deps: { ownership },
    })
    const session = await t.core.sessions.create()
    await expect(t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })).rejects.toMatchObject(
      { code: 'context_overflow' },
    )
    expect(ownership.phaseOf('m:4b')).toBeUndefined()
  })

  it("explains, and sends nothing, when another app's model has too small a window", async () => {
    const t = await createTestCore({
      script: [say('never')],
      loaded: [loadedModel('m:4b', 1024)],
    })
    const session = await t.core.sessions.create()
    await expect(t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })).rejects.toMatchObject(
      {
        code: 'context_overflow',
        message: expect.stringMatching(
          /m:4b has room for 1,024 tokens.*another app.*Suggested models/s,
        ) as unknown,
      },
    )
    expect(t.provider.requests()).toHaveLength(0)
  })

  it('explains a model trained for too little, even when it is not loaded yet', async () => {
    const t = await createTestCore({
      script: [say('never')],
      loaded: [],
      config: { allowColdLoad: true },
      maxContexts: { 'm:4b': 1024 },
    })
    const session = await t.core.sessions.create()
    await expect(t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' })).rejects.toMatchObject(
      {
        code: 'context_overflow',
        message: expect.stringMatching(/trained for only 1,024/) as unknown,
      },
    )
    expect(t.provider.requests()).toHaveLength(0)
  })

  it('asks before reloading a model SIRUS owns at a larger window, then runs on it', async () => {
    const seen: AskRequest[] = []
    const { t, events } = await start(
      {
        loaded: [loadedModel('m:4b', 1024)],
        deps: { ownership: owning('m:4b') },
      },
      { ask: answerWith('load', seen) },
    )
    const card = seen[0]
    expect(card?.kind === 'question' && card.question.prompt).toMatch(
      /m:4b is loaded with room for 1,024 tokens, but this turn needs about [\d,]+\. Reload it with room for 16,384/,
    )
    expect(t.provider.requests()[0]).toMatchObject({ model: 'm:4b', numCtx: 16_384 })
    expect(finalOf(events).ending).toBe('answered')
  })

  it('ends the turn without sending anything when the reload is declined', async () => {
    const { t, events } = await start(
      { loaded: [loadedModel('m:4b', 1024)], deps: { ownership: owning('m:4b') } },
      { ask: answerWith('cancel') },
    )
    expect(t.provider.requests()).toHaveLength(0)
    expect(finalOf(events).ending).toBe('cancelled')
  })

  it('leaves a model with room alone: no note, no question', async () => {
    const seen: AskRequest[] = []
    const { t } = await start(
      { loaded: [loadedModel('m:4b', 32_768)] },
      { ask: answerWith('load', seen) },
    )
    expect(seen).toHaveLength(0)
    expect(modelsCalled(t)).toEqual(['m:4b'])
  })
})

describe('a model trained for a short window is not picked by the router', () => {
  it('keeps the loaded model, with the reason, instead of offering the short-window one', async () => {
    const t = await createTestCore({
      script: [say('Done.')],
      models: [SMALL, BIG],
      loaded: [loadedModel('m:4b', 16_384)],
      maxContexts: { 'big:27b': 4096 },
    } satisfies TestCoreOptions)
    const store = createProfileStore(join(t.dataDir, 'profiles'))
    await store.write(
      sampleProfile({
        model: 'big:27b',
        digest: 'sha256-big',
        runtimeId: 'fake',
        probeVersion: PROBE_VERSION,
        tier: 'standard',
      }),
    )
    const session = await t.core.sessions.create()
    const seen: AskRequest[] = []
    const started = await t.core.startTurn(session.id, {
      text: 'research the latest news on solar panels',
      orchestrator: true,
      ask: answerWith('load', seen),
    })
    const events = await collect(started.events)
    expect(seen).toHaveLength(0)
    expect(modelsCalled(t)).toEqual(['m:4b'])
    const notes = events.flatMap((e) => (e.type === 'progress.note' ? [e.text] : []))
    expect(notes.join('\n')).toMatch(/Not using big:27b: it supports only 4,096 tokens/)
  })
})
