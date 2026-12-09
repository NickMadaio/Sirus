import { describe, expect, it } from 'vitest'
import { createMockSearchKeys } from './mock-search-keys.js'

describe('the mock search keys', () => {
  it('remember only that a key is set, and forget it on remove', async () => {
    const keys = createMockSearchKeys()
    expect(await keys.list()).toEqual([
      { provider: 'brave', set: false },
      { provider: 'tavily', set: false },
      { provider: 'exa', set: false },
    ])
    expect(await keys.set('tavily', 'tvly-secret-value')).toEqual({ provider: 'tavily', set: true })
    expect(JSON.stringify(await keys.list())).not.toContain('tvly-secret-value')
    expect((await keys.list())[1]).toEqual({ provider: 'tavily', set: true })
    expect(await keys.remove('tavily')).toEqual({ provider: 'tavily', set: false })
  })
})
