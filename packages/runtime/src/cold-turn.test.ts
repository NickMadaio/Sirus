import type {
  Ask,
  AskRequest,
  AskResponse,
  LoadRequest,
  LoadedModel,
  TurnEvent,
} from '@sirus/contracts'
import { describe, expect, it, vi } from 'vitest'
import { loadedModel, modelInfo } from './testing/models.js'
import { collect, createTestCore, finalOf, say, scriptedProvider } from './testing/harness.js'

const GIB = 1024 ** 3
const NOW = Date.parse('2026-12-09T10:00:00.000Z')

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

interface Options {
  readonly loaded: readonly LoadedModel[]
  readonly sizeBytes?: number
  readonly available?: number
}

interface Room {
  available: number
}

async function setup(options: Options) {
  const state = { loaded: options.loaded }
  const signals: (AbortSignal | undefined)[] = []
  const room: Room = { available: options.available ?? 40 * GIB }
  const loadModel = vi.fn((request: LoadRequest, signal?: AbortSignal) => {
    signals.push(signal)
    state.loaded = [
      ...state.loaded,
      {
        ...loadedModel(request.model, request.numCtx),
        expiresAt: new Date(NOW + 1_800_000).toISOString(),
      },
    ]
    return Promise.resolve()
  })
  const inner = scriptedProvider({
    script: [say('ok')],
    models: [
      modelInfo('m:4b'),
      modelInfo('cold:2b', { sizeBytes: options.sizeBytes ?? 1.5 * GIB }),
    ],
  })
  const provider = {
    ...inner,
    loadedModels: () => Promise.resolve(state.loaded),
    unloadModel: () => Promise.resolve(),
    loadModel,
  }
  const t = await createTestCore({
    script: [],
    config: { allowColdLoad: false },
    deps: { provider, availableMemBytes: () => Promise.resolve(room.available) },
  })
  return { ...t, state, loadModel, inner, room, signals }
}

async function runOn(t: Awaited<ReturnType<typeof setup>>, ask: Ask, model = 'cold:2b') {
  const session = await t.core.sessions.create()
  const started = await t.core.startTurn(session.id, { text: 'hi there', model, ask })
  const events = await collect(started.events)
  return { started, events }
}

const questions = (events: readonly TurnEvent[]) =>
  events.flatMap((event) => (event.type === 'question' ? [event.question] : []))

describe('a turn on a model that is not loaded', () => {
  it('asks to load it when it fits, and loads and runs it on a yes', async () => {
    const t = await setup({ loaded: [loadedModel('m:4b', 16384)] })
    const seen: AskRequest[] = []
    const { events } = await runOn(t, answerWith('load', seen))
    const [question] = questions(events)
    expect(question?.prompt).toMatch(/Load cold:2b\?.*needs about .* GB.* GB (is )?free/s)
    expect(question?.choices?.map((c) => c.label)).toEqual(['Load it', 'Use m:4b instead'])
    expect(t.loadModel).toHaveBeenCalledTimes(1)
    expect(t.inner.requests().map((r) => r.model)).toEqual(['cold:2b'])
    expect((await t.core.memoryStatus()).loaded.find((m) => m.name === 'cold:2b')?.owner).toBe(
      'sirus',
    )
    expect(finalOf(events).ending).toBe('answered')
  })

  it("passes the turn's cancel signal to the load", async () => {
    const t = await setup({ loaded: [loadedModel('m:4b', 16384)] })
    await runOn(t, answerWith('load'))
    const [signal] = t.signals
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal?.aborted).toBe(false)
  })

  it('says why a yes could not load, and carries on with the loaded model', async () => {
    const t = await setup({ loaded: [loadedModel('m:4b', 16384)] })
    const yesAfterRoomShrinks: Ask = (request, signal) => {
      t.room.available = 2 * GIB
      return answerWith('load')(request, signal)
    }
    const { events } = await runOn(t, yesAfterRoomShrinks)
    const notes = events.flatMap((e) => (e.type === 'progress.note' ? [e.text] : []))
    expect(
      notes.some((text) =>
        /Couldn't load cold:2b: it needs about .* GB, but only .* (MB|GB) is free/.test(text),
      ),
    ).toBe(true)
    expect(t.loadModel).not.toHaveBeenCalled()
    expect(t.inner.requests().map((r) => r.model)).toEqual(['m:4b'])
    expect(finalOf(events).ending).toBe('answered')
  })

  it('runs the loaded model on a no, and loads nothing', async () => {
    const t = await setup({ loaded: [loadedModel('m:4b', 16384)] })
    const { events } = await runOn(t, answerWith('keep'))
    expect(t.loadModel).not.toHaveBeenCalled()
    expect(t.inner.requests().map((r) => r.model)).toEqual(['m:4b'])
    expect(finalOf(events).ending).toBe('answered')
  })

  it('with nothing else loaded, a no ends the turn without running anything', async () => {
    const t = await setup({ loaded: [] })
    const { events } = await runOn(t, answerWith('cancel'))
    expect(t.loadModel).not.toHaveBeenCalled()
    expect(t.inner.requests()).toHaveLength(0)
    expect(finalOf(events).ending).toBe('cancelled')
  })

  it('with nothing else loaded, a yes loads it and runs it', async () => {
    const t = await setup({ loaded: [] })
    const { events } = await runOn(t, answerWith('load'))
    expect(t.loadModel).toHaveBeenCalledTimes(1)
    expect(t.inner.requests().map((r) => r.model)).toEqual(['cold:2b'])
    expect(finalOf(events).ending).toBe('answered')
  })

  it('explains a model that would not fit and offers the loaded one, loading nothing', async () => {
    const t = await setup({ loaded: [loadedModel('m:4b', 16384)], sizeBytes: 60 * GIB })
    const { events } = await runOn(t, answerWith('keep'))
    const [question] = questions(events)
    expect(question?.prompt).toMatch(/cold:2b needs about .* GB, but only .* GB is free/)
    expect(question?.prompt).toContain("SIRUS will not unload another app's models")
    expect(question?.prompt).toContain('m:4b, which is already loaded')
    expect(question?.choices?.map((c) => c.label)).toEqual(['Use m:4b instead', 'Cancel'])
    expect(t.loadModel).not.toHaveBeenCalled()
    expect(t.inner.requests().map((r) => r.model)).toEqual(['m:4b'])
  })

  it('refuses at once, with the reason, when it would not fit and nothing is loaded', async () => {
    const t = await setup({ loaded: [], sizeBytes: 60 * GIB })
    const session = await t.core.sessions.create()
    await expect(
      t.core.startTurn(session.id, { text: 'hi', model: 'cold:2b', ask: answerWith('load') }),
    ).rejects.toMatchObject({
      code: 'memory_insufficient',
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      message: expect.stringMatching(/needs about/),
    })
    expect(t.loadModel).not.toHaveBeenCalled()
  })

  it('does not ask for a model that is already loaded', async () => {
    const t = await setup({ loaded: [loadedModel('cold:2b', 16384)] })
    const { events } = await runOn(t, answerWith('load'))
    expect(questions(events)).toHaveLength(0)
    expect(t.loadModel).not.toHaveBeenCalled()
  })
})
