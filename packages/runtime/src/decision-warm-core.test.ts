import type { LoadRequest, LoadedModel } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { details, loadedModel, modelInfo } from './testing/models.js'
import { collect, createTestCore, say, scriptedProvider } from './testing/harness.js'

const GIB = 1024 ** 3
const models = [modelInfo('m:4b'), modelInfo('big:9b'), modelInfo('tev1:0.8b')]

/** A decision backend that answers every question with the given skill and role. */
function decisionFetch(skill: string, role: string) {
  const calls: string[] = []
  const fetch = (url: string, init?: RequestInit): Promise<Response> => {
    calls.push(url)
    const request = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      questions: Record<string, { criteria?: Record<string, unknown> }>
    }
    const answers: Record<string, unknown> = {}
    for (const [name, pick] of [
      ['skill', skill],
      ['model', role],
    ] as const) {
      const options = Object.keys(request.questions[name]?.criteria ?? {})
      if (options.length === 0) continue
      answers[name] = {
        type: 'choice',
        choice: pick,
        probabilities: Object.fromEntries(
          options.map((o) => [o, o === pick ? 0.9 : 0.1 / (options.length - 1)]),
        ),
        confidence: 0.9,
      }
    }
    return Promise.resolve(new Response(JSON.stringify({ model: 'tev1:0.8b', answers })))
  }
  return { fetch, calls }
}

async function start(options: {
  readonly loaded?: LoadedModel[]
  readonly available?: number
  readonly fetch?: ReturnType<typeof decisionFetch>['fetch']
}) {
  const state = { loaded: options.loaded ?? [loadedModel('m:4b', 16384)] }
  const loads: LoadRequest[] = []
  const inner = scriptedProvider({ script: [say('ok')], models, loaded: state.loaded })
  const provider = {
    ...inner,
    loadedModels: () => Promise.resolve(state.loaded),
    showModel: (name: string) => Promise.resolve(details(name)),
    loadModel: (request: LoadRequest) => {
      loads.push(request)
      state.loaded = [...state.loaded, { ...loadedModel(request.model, request.numCtx) }]
      return Promise.resolve()
    },
  }
  // The decision model has no generate route: warming it is a decision call, and that call lands it.
  const warmCalls: unknown[] = []
  const answering = options.fetch ?? (() => Promise.resolve(new Response('{}')))
  const fetch = (url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      model?: string
      keep_alive?: number
      questions?: Record<string, unknown>
    }
    if (body.questions?.ready !== undefined && body.model !== undefined) {
      warmCalls.push(body)
      state.loaded = [...state.loaded, loadedModel(body.model, 4096)]
      return Promise.resolve(
        new Response(
          JSON.stringify({ model: body.model, answers: { ready: { type: 'noul', noul: 0.5 } } }),
        ),
      )
    }
    return answering(url, init)
  }
  const t = await createTestCore({
    script: [],
    deps: {
      provider,
      fetch,
      ...(options.available === undefined
        ? {}
        : { availableMemBytes: () => Promise.resolve(options.available ?? 0) }),
    },
    config: { decision: { model: 'tev1:0.8b' } },
  })
  return { t, loads, warmCalls, inner }
}

describe('the decision model warm-up', () => {
  it('loads on core start through the loader, with an explicit keep-alive', async () => {
    const { t, loads, warmCalls } = await start({})
    expect((await t.core.warmDecisionModel()).kind).toBe('ready')
    // Never an empty generate: a decision model refuses it. One decision call loads it instead.
    expect(loads).toHaveLength(0)
    expect(warmCalls).toHaveLength(1)
    expect(warmCalls[0]).toMatchObject({ model: 'tev1:0.8b' })
    expect((warmCalls[0] as { keep_alive: number }).keep_alive).toBeGreaterThan(0)
    expect(t.core.decisionStatus().kind).toBe('ready')
  })

  it('says why when it will not fit, and the turn uses the rules and says so', async () => {
    const { t, warmCalls } = await start({ available: 0.2 * GIB })
    const state = await t.core.warmDecisionModel()
    expect(state.kind).toBe('wont_fit')
    expect(warmCalls).toHaveLength(0)
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hi', orchestrator: true })
    const events = await collect(turn.events)
    const note = events.find((e) => e.type === 'progress.note' && e.routing === true)
    expect(note?.type === 'progress.note' && note.text).toContain("won't fit in memory")
  })

  it('is never a model to chat with, though it stays in the memory accounting', async () => {
    const { fetch } = decisionFetch('chat', 'small')
    const { t, inner } = await start({ fetch })
    await t.core.warmDecisionModel()
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hello there', orchestrator: true })
    await collect(turn.events)
    expect(turn.routing.source).toBe('decision')
    expect(inner.requests().every((request) => request.model !== 'tev1:0.8b')).toBe(true)
  })
})

describe('hard features win over the decision model', () => {
  const ready = async (skill: string, role: string) => {
    const { fetch } = decisionFetch(skill, role)
    const loaded = [loadedModel('m:4b', 16384), loadedModel('big:9b', 16384)]
    const { t } = await start({ fetch, loaded })
    await t.core.warmDecisionModel()
    return t
  }

  it('an attached image keeps the vision role', async () => {
    const t = await ready('code', 'coder')
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, {
      text: 'what is in this',
      attachments: ['photo.png'],
      orchestrator: true,
    })
    await collect(turn.events)
    expect(turn.routing.role).toBe('vision')
    expect(turn.skill).toBe('chat')
  })

  it("the user's own model pick is the model that runs", async () => {
    const t = await ready('chat', 'small')
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, {
      text: 'hello there',
      model: 'big:9b',
      orchestrator: true,
    })
    await collect(turn.events)
    expect(turn.model.name).toBe('big:9b')
  })
})
