import { AppApiError } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { createStore } from './store.js'

const unreachable = (): Promise<never> =>
  Promise.reject(
    new AppApiError(
      'provider_unreachable',
      'Could not reach the model runtime (ECONNREFUSED)',
      502,
    ),
  )

describe('store: the model runtime is down', () => {
  it('still lists chats and projects, with no models and a clear error', async () => {
    const store = createStore({ ...createMockCore({ speed: Infinity }), models: unreachable })
    await store.refresh()
    expect(store.sessions.value.length).toBeGreaterThan(0)
    expect(store.projects.value.length).toBeGreaterThan(0)
    expect(store.models.value).toEqual([])
    expect(store.error.value).not.toBeNull()
  })
})
