import { describe, expect, it } from 'vitest'
import { createMockPermissions } from './mock-permissions.js'

describe('mock permissions', () => {
  it('starts with nothing granted, and only a request grants one', async () => {
    const mock = createMockPermissions()
    expect(await mock.check()).toEqual({
      status: 'checked',
      accessibility: false,
      screenRecording: false,
    })
    expect(await mock.request('screenRecording')).toEqual({
      status: 'checked',
      accessibility: false,
      screenRecording: true,
    })
    expect(await mock.check()).toMatchObject({ accessibility: false, screenRecording: true })
  })
})
