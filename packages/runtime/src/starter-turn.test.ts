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
import type { SirusCoreConfigInput } from './config.js'

const GIB = 1024 ** 3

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
  readonly models: ReturnType<typeof modelInfo>[]
  readonly config?: Partial<SirusCoreConfigInput>
  readonly available?: number
}

async function setup(options: Options) {
  let resident: readonly LoadedModel[] = []
  const loadModel = vi.fn((request: LoadRequest) => {
    resident = [...resident, { ...loadedModel(request.model, request.numCtx) }]
    return Promise.resolve()
  })
  const inner = scriptedProvider({ script: [say('ok')], models: options.models })
  const provider = {
    ...inner,
    loadedModels: () => Promise.resolve(resident),
    unloadModel: () => Promise.resolve(),
    loadModel,
  }
  const t = await createTestCore({
    script: [],
    config: { allowColdLoad: false, ...options.config },
    deps: {
      provider,
      availableMemBytes: () => Promise.resolve(options.available ?? 40 * GIB),
    },
  })
  return { ...t, loadModel, inner }
}

async function chat(t: Awaited<ReturnType<typeof setup>>, ask: Ask) {
  const session = await t.core.sessions.create()
  const started = await t.core.startTurn(session.id, { text: 'hi there', ask })
  return collect(started.events)
}

const questions = (events: readonly TurnEvent[]) =>
  events.flatMap((event) => (event.type === 'question' ? [event.question] : []))

const small = (name: string, gib = 1.5) => modelInfo(name, { sizeBytes: gib * GIB })

describe('a chat with nothing loaded and no model named', () => {
  it('asks to load the smallest installed model that fits, and runs it on a yes', async () => {
    const t = await setup({ models: [small('big:8b', 6), small('tiny:1b', 1)] })
    const events = await chat(t, answerWith('load'))
    expect(questions(events)[0]?.prompt).toMatch(/Load tiny:1b\?.*needs about/s)
    expect(t.loadModel).toHaveBeenCalledTimes(1)
    expect(t.inner.requests().map((r) => r.model)).toEqual(['tiny:1b'])
    expect(finalOf(events).ending).toBe('answered')
  })

  it('ends the turn and loads nothing on a no', async () => {
    const t = await setup({ models: [small('tiny:1b')] })
    const events = await chat(t, answerWith('cancel'))
    expect(t.loadModel).not.toHaveBeenCalled()
    expect(finalOf(events).ending).toBe('cancelled')
  })

  it("prefers the chat role's model (small; the built-in by default) over a smaller one", async () => {
    const t = await setup({
      models: [small('tiny:1b', 1), small('builtin:2b', 2.7)],
      config: { roles: { small: 'builtin:2b' } },
    })
    const events = await chat(t, answerWith('load'))
    expect(questions(events)[0]?.prompt).toMatch(/Load builtin:2b\?/)
  })

  it('skips a model that does not fit for one that does', async () => {
    const t = await setup({
      models: [small('huge:70b', 60), small('tiny:1b', 1)],
      config: { roles: { small: 'huge:70b' } },
    })
    const events = await chat(t, answerWith('load'))
    expect(questions(events)[0]?.prompt).toMatch(/Load tiny:1b\?/)
  })

  it('loads without asking when loading is already allowed', async () => {
    const t = await setup({ models: [small('tiny:1b')], config: { allowColdLoad: true } })
    const events = await chat(t, answerWith('cancel'))
    expect(questions(events)).toHaveLength(0)
    expect(t.inner.requests().map((r) => r.model)).toEqual(['tiny:1b'])
    expect(finalOf(events).ending).toBe('answered')
  })

  it('says nothing fits, and what to do, when no installed model fits', async () => {
    const t = await setup({ models: [small('huge:70b', 60)] })
    const session = await t.core.sessions.create()
    await expect(t.core.startTurn(session.id, { text: 'hi' })).rejects.toThrow(
      /No model fits in memory right now.*Settings › Models/,
    )
    expect(t.loadModel).not.toHaveBeenCalled()
  })

  it('says to get a model when none is installed', async () => {
    const t = await setup({ models: [] })
    const session = await t.core.sessions.create()
    await expect(t.core.startTurn(session.id, { text: 'hi' })).rejects.toThrow(/ollama pull/)
  })
})
