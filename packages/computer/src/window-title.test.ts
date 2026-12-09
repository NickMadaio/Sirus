import { describe, expect, it } from 'vitest'
import { DEFAULT_DENY_LIST } from './deny-list.js'
import type { HelperClient } from './helper-client.js'
import { createWindowTitleReader } from './window-title.js'

function helperFor(front: { name: string; bundleId: string }, title: string | null) {
  const calls: string[] = []
  const helper = {
    closed: false,
    close: () => undefined,
    call(method: string) {
      calls.push(method)
      if (method === 'frontmost') return Promise.resolve({ ...front, pid: 4 })
      if (method === 'window_title') return Promise.resolve({ app: front.name, title })
      return Promise.reject(new Error(method))
    },
  } as unknown as HelperClient
  return { helper, calls }
}

describe('the window title reader', () => {
  const notes = { name: 'Notes', bundleId: 'com.apple.Notes' }

  it('returns the title of an allowed front app', async () => {
    const { helper } = helperFor(notes, 'Groceries')
    const read = createWindowTitleReader(helper, DEFAULT_DENY_LIST)
    expect(await read(notes)).toBe('Groceries')
  })

  it('never asks the helper about a denied app', async () => {
    const manager = { name: '1Password', bundleId: 'com.1password.1password' }
    const { helper, calls } = helperFor(manager, 'Vault')
    expect(await createWindowTitleReader(helper, DEFAULT_DENY_LIST)(manager)).toBeUndefined()
    expect(calls).toEqual([])
  })

  it('refuses a private window, an unknown bundle and a disagreeing helper', async () => {
    const safari = { name: 'Safari', bundleId: 'com.apple.Safari' }
    const priv = helperFor(safari, 'Private Browsing')
    expect(await createWindowTitleReader(priv.helper, DEFAULT_DENY_LIST)(safari)).toBeUndefined()
    const { helper } = helperFor(notes, 'x')
    const read = createWindowTitleReader(helper, DEFAULT_DENY_LIST)
    expect(await read({ name: 'Notes', bundleId: undefined })).toBeUndefined()
    expect(await read({ name: 'Mail', bundleId: 'com.apple.mail' })).toBeUndefined()
  })
})
