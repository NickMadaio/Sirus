import { describe, expect, it } from 'vitest'
import { MOCK_PICKED_FOLDER, withMockPickFolder } from './mock-bridge.js'

describe('withMockPickFolder', () => {
  it('adds a picker that resolves to a sample path', async () => {
    const next = withMockPickFolder({})
    expect(await next.pickFolder?.()).toBe(MOCK_PICKED_FOLDER)
  })

  it('keeps a real picker and the other hooks', () => {
    const pickFolder = (): Promise<string | null> => Promise.resolve(null)
    const hide = (): void => undefined
    expect(withMockPickFolder({ pickFolder, hide })).toEqual({ pickFolder, hide })
  })
})
