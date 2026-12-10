import { describe, expect, it } from 'vitest'
import { createAppClient } from './client.js'
import { fakeFetch } from './fixtures.js'
import { OrchestratorTestSchema } from './orchestrator-schemas.js'
import { ROUTES } from './routes.js'

const base = { baseUrl: 'http://127.0.0.1:9', token: 'tok' }
const info = { enabled: true, supported: true, model: 'tev1:0.8b', approxMb: 830, installed: true }

describe('orchestrator client', () => {
  it('reads the decision model with GET and tests it with POST', async () => {
    const { fetch, calls } = fakeFetch(200, info)
    const client = createAppClient({ ...base, fetch })
    expect(await client.orchestrator()).toEqual(info)
    await client.testOrchestrator().catch(() => undefined)
    expect(calls.map((c) => [c.init.method, c.url.replace(base.baseUrl, '')])).toEqual([
      ['GET', '/api/orchestrator'],
      ['POST', '/api/orchestrator/test'],
    ])
    expect(Object.values(ROUTES).map((r) => r.path)).toContain('/api/orchestrator')
  })

  it('accepts a result and a failure, and nothing else', () => {
    const pick = { choice: 'research', confidence: 0.8 }
    const ok = {
      ok: true,
      model: 'm',
      sample: 's',
      skill: pick,
      role: pick,
      clarify: false,
      ms: 120,
    }
    expect(OrchestratorTestSchema.safeParse(ok).success).toBe(true)
    expect(OrchestratorTestSchema.safeParse({ ok: false, error: 'not installed' }).success).toBe(
      true,
    )
    expect(OrchestratorTestSchema.safeParse({ ok: true }).success).toBe(false)
  })
})
