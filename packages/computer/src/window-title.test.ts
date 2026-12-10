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

  it('strips secrets from the title before any caller sees it', async () => {
    const { helper } = helperFor(notes, 'token=abc123secret and sk-abcdefghijklmnopqrstuvwx')
    const title = await createWindowTitleReader(helper, DEFAULT_DENY_LIST)(notes)
    expect(title).not.toContain('abc123secret')
    expect(title).not.toContain('sk-abcdefghij')
    expect(title).toContain('[redacted]')
  })

  it('passes the abort signal on to the helper', async () => {
    const seen: (AbortSignal | undefined)[] = []
    const helper = {
      closed: false,
      close: () => undefined,
      call(method: string, _params: unknown, options?: { signal?: AbortSignal }) {
        seen.push(options?.signal)
        if (method === 'frontmost') return Promise.resolve({ ...notes, pid: 4 })
        return Promise.resolve({ app: notes.name, title: 'x' })
      },
    } as unknown as HelperClient
    const controller = new AbortController()
    await createWindowTitleReader(helper, DEFAULT_DENY_LIST)(notes, controller.signal)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((signal) => signal === controller.signal)).toBe(true)
  })
})
