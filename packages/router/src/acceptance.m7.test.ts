import { describe, expect, it } from 'vitest'
import type { ChatRequest, ModelProvider, ProviderChunk } from '@sirus/contracts'
import { ROUTING_CASES, type RoutingCase } from './__fixtures__/routing.js'
import { extractFeatures } from './features.js'
import { route, type RoutedDecision } from './route.js'
import type { RouterModel } from './router-model.js'
import { fakeProvider } from './testing.js'

interface Score {
  readonly skillRate: number
  readonly roleRate: number
  readonly decisions: readonly RoutedDecision[]
}

const featuresOf = (item: RoutingCase) =>
  extractFeatures({
    text: item.text,
    ...(item.attachments === undefined ? {} : { attachments: item.attachments }),
    ...(item.gitRepo === undefined ? {} : { gitRepo: item.gitRepo }),
  })

async function score(router?: RouterModel): Promise<Score> {
  const scored = await Promise.all(
    ROUTING_CASES.map(async (item) => ({
      item,
      decision: await route({ features: featuresOf(item), router }),
    })),
  )
  const rate = (hit: (item: RoutingCase, d: RoutedDecision) => boolean): number =>
    scored.filter(({ item, decision }) => hit(item, decision)).length / scored.length
  return {
    decisions: scored.map(({ decision }) => decision),
    skillRate: rate((item, d) => d.skill === item.skill),
    roleRate: rate((item, d) => item.roles.includes(d.role)),
  }
}

/** A "model" that reads the request out of the prompt and answers as the fixture says. */
function scriptedRouter(): { readonly router: RouterModel; readonly asked: () => number } {
  let asked = 0
  const base = fakeProvider([])
  const provider: ModelProvider = {
    ...base,
    async *chat(request: ChatRequest): AsyncGenerator<ProviderChunk> {
      asked += 1
      const prompt = request.messages.at(-1)?.content ?? ''
      const item = ROUTING_CASES.find((c) => prompt.includes(`Request: ${c.text}`))
      const answer = item?.router ?? {
        skill: item?.skill ?? 'chat',
        role: item?.roles[0] ?? 'small',
        confidence: 0.9,
      }
      await Promise.resolve()
      yield { type: 'content', delta: JSON.stringify(answer) }
      yield {
        type: 'done',
        stats: {
          loadDurationMs: 0,
          promptTokens: 1,
          evalTokens: 1,
          totalDurationMs: 1,
          doneReason: 'stop',
        },
      }
    },
  }
  return { router: { provider, model: 'small:4b', numCtx: 16_384 }, asked: () => asked }
}

describe('M7 acceptance 1: 48 labelled requests', () => {
  it('has 48 labelled requests across all four skills', () => {
    expect(ROUTING_CASES).toHaveLength(48)
    for (const skill of ['chat', 'code', 'research', 'computer'] as const) {
      expect(ROUTING_CASES.filter((c) => c.skill === skill).length).toBeGreaterThanOrEqual(8)
    }
  })

  it('the policy table alone picks the right skill at least 95% and an acceptable role at least 80%', async () => {
    const result = await score()
    expect(result.skillRate).toBeGreaterThanOrEqual(0.95)
    expect(result.roleRate).toBeGreaterThanOrEqual(0.8)
    expect(result.decisions.every((d) => d.source === 'table')).toBe(true)
  })

  it('the table plus a scripted router model meets the same bars, and does better', async () => {
    const alone = await score()
    const { router, asked } = scriptedRouter()
    const result = await score(router)
    expect(result.skillRate).toBeGreaterThanOrEqual(0.9)
    expect(result.roleRate).toBeGreaterThanOrEqual(0.8)
    expect(result.skillRate).toBeGreaterThan(alone.skillRate)
    const unsure = alone.decisions.filter((d) => d.table.confidence === 'low').length
    expect(asked()).toBe(unsure)
    expect(asked()).toBeLessThan(ROUTING_CASES.length)
  })

  it('a router model that fails costs nothing: the table result stands', async () => {
    const broken: RouterModel = { provider: fakeProvider([]), model: 'small:4b', numCtx: 16_384 }
    const alone = await score()
    const result = await score(broken)
    expect(result.skillRate).toBe(alone.skillRate)
    expect(result.roleRate).toBe(alone.roleRate)
  })
})
