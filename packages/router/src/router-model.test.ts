import { describe, expect, it } from 'vitest'
import { SirusError } from '@sirus/contracts'
import { extractFeatures } from './features.js'
import { decideByTable } from './policy.js'
import { route } from './route.js'
import { ROUTER_FORMAT, askRouterModel, routerRequest, type RouterModel } from './router-model.js'
import { fakeProvider, type FakeReply } from './testing.js'

const features = extractFeatures({ text: 'research the best test framework', gitRepo: true })
const guess = decideByTable(features)

function routerWith(replies: readonly FakeReply[], patch: Partial<RouterModel> = {}) {
  const provider = fakeProvider(replies)
  const router: RouterModel = { provider, model: 'small:4b', numCtx: 16_384, ...patch }
  return { provider, router }
}

const answer = (skill: string, role: string, confidence: number): string =>
  JSON.stringify({ skill, role, confidence })

describe('routerRequest', () => {
  it('is one schema-constrained, non-thinking, short call at the loaded context', () => {
    const { router } = routerWith([], { keepAlive: 1800 })
    const request = routerRequest(router, features, guess)
    expect(request).toMatchObject({
      model: 'small:4b',
      numCtx: 16_384,
      think: false,
      maxTokens: 64,
      temperature: 0,
      keepAlive: 1800,
      format: ROUTER_FORMAT,
    })
    expect(ROUTER_FORMAT).toMatchObject({
      type: 'object',
      required: ['skill', 'role', 'confidence'],
    })
    expect(request.messages.at(-1)?.content).toContain('git repository')
    expect(request.messages.at(-1)?.content).toContain('research the best test framework')
  })

  it('can leave think out for a model that rejects it, or ask for a level', () => {
    const omitted = routerRequest(routerWith([], { think: 'omit' }).router, features, guess)
    expect(omitted).not.toHaveProperty('think')
    const low = routerRequest(routerWith([], { think: 'low' }).router, features, guess)
    expect(low.think).toBe('low')
  })

  it('names what is attached, and sends no keepAlive when none was given', () => {
    const { router } = routerWith([])
    const request = routerRequest(
      router,
      extractFeatures({ text: 'x', attachments: ['a.png'] }),
      guess,
    )
    expect(request.messages.at(-1)?.content).toContain('Attached: image')
    expect(request).not.toHaveProperty('keepAlive')
  })
})

describe('askRouterModel', () => {
  it('returns a validated decision', async () => {
    const { router } = routerWith([answer('research', 'standard', 0.9)])
    expect(await askRouterModel(router, features, guess)).toMatchObject({
      skill: 'research',
      role: 'standard',
      confidence: 0.9,
    })
  })

  it.each([
    ['not json', 'I think research'],
    ['wrong shape', JSON.stringify({ skill: 'dance', role: 'small', confidence: 1 })],
    ['extra keys', JSON.stringify({ skill: 'chat', role: 'small', confidence: 1, why: 'x' })],
    ['low confidence', answer('chat', 'small', 0.2)],
  ])('returns nothing for %s', async (_name, reply) => {
    const { router } = routerWith([reply])
    expect(await askRouterModel(router, features, guess)).toBeUndefined()
  })

  it('returns nothing when the provider fails or the call is cancelled', async () => {
    const failing = routerWith([{ throws: new SirusError('provider_unreachable', 'down') }])
    expect(await askRouterModel(failing.router, features, guess)).toBeUndefined()
    const controller = new AbortController()
    const hung = routerWith([{ hang: true }])
    const pending = askRouterModel(hung.router, features, guess, controller.signal)
    controller.abort()
    expect(await pending).toBeUndefined()
  })

  it('gives up after its own time limit', async () => {
    const { router } = routerWith([{ hang: true }], { timeoutMs: 20 })
    expect(await askRouterModel(router, features, guess)).toBeUndefined()
  })

  it('honours a stricter confidence bar', async () => {
    const { router } = routerWith([answer('code', 'coder', 0.6)], { minConfidence: 0.8 })
    expect(await askRouterModel(router, features, guess)).toBeUndefined()
  })
})

describe('route', () => {
  it('uses the table alone when it is sure, and never calls the model', async () => {
    const { provider, router } = routerWith([])
    const sure = extractFeatures({ text: 'fix the failing build' })
    const decision = await route({ features: sure, router })
    expect(decision).toMatchObject({ skill: 'code', source: 'table' })
    expect(provider.requests()).toHaveLength(0)
  })

  it('asks the model when the table is unsure and a router is available', async () => {
    const { provider, router } = routerWith([answer('research', 'large', 0.9)])
    const decision = await route({ features, router })
    expect(decision).toMatchObject({ skill: 'research', role: 'large', source: 'router' })
    expect(decision.table.confidence).toBe('low')
    expect(provider.requests()).toHaveLength(1)
  })

  it('keeps the table answer when there is no router or the model fails', async () => {
    const without = await route({ features })
    expect(without).toMatchObject({ skill: 'code', source: 'table' })
    const { router } = routerWith(['garbage'])
    expect(await route({ features, router })).toMatchObject({ skill: 'code', source: 'table' })
  })

  it('does not ask the model when the user named the skill', async () => {
    const { provider, router } = routerWith([])
    const named = extractFeatures({
      text: 'research the best test framework',
      explicitSkill: 'code',
    })
    expect(await route({ features: named, router })).toMatchObject({
      skill: 'code',
      source: 'table',
    })
    expect(provider.requests()).toHaveLength(0)
  })
})
