import { describe, expect, it } from 'vitest'
import {
  cacheSecrets,
  createMacKeychain,
  createSecretStore,
  SECRET_SERVICE,
  unsupportedSecretStore,
} from './secrets.js'
import type { ExecFn, ExecOptions, ExecResult } from './types.js'

interface Call {
  readonly command: string
  readonly args: readonly string[]
  readonly options?: ExecOptions
}

function fakeExec(reply: Partial<ExecResult> = {}, only?: string): { exec: ExecFn; calls: Call[] } {
  const calls: Call[] = []
  const exec: ExecFn = (command, args, options) => {
    calls.push({ command, args, ...(options === undefined ? {} : { options }) })
    const applies = only === undefined || args[0] === only
    return Promise.resolve({ code: 0, stdout: '', stderr: '', ...(applies ? reply : {}) })
  }
  return { exec, calls }
}

describe('the macOS keychain store', () => {
  it('reads one item and drops the trailing newline', async () => {
    const { exec, calls } = fakeExec({ stdout: 'tvly-abc\n' })
    expect(await createMacKeychain(exec).get('tavily')).toBe('tvly-abc')
    expect(calls[0]).toEqual({
      command: '/usr/bin/security',
      args: ['find-generic-password', '-s', SECRET_SERVICE, '-a', 'tavily', '-w'],
    })
  })

  it('says nothing is there when the item is not found', async () => {
    const byCode = fakeExec({ code: 44, stderr: 'security: could not be found' })
    expect(await createMacKeychain(byCode.exec).get('brave')).toBeUndefined()
    const byText = fakeExec({ code: 1, stderr: 'returned -25300' })
    expect(await createMacKeychain(byText.exec).get('brave')).toBeUndefined()
  })

  it('reports any other keychain failure without the secret', async () => {
    const { exec } = fakeExec({ code: 1, stderr: 'User interaction is not allowed.' })
    await expect(createMacKeychain(exec).get('exa')).rejects.toMatchObject({ code: 'tool_failed' })
  })

  it('writes through stdin as hex, so the key is never in the arguments', async () => {
    const { exec, calls } = fakeExec()
    await createMacKeychain(exec).set('brave', 'BSA-key_123')
    const call = calls[0]
    expect(call?.args).toEqual(['-i'])
    expect(JSON.stringify(call?.args)).not.toContain('BSA-key_123')
    const hex = Buffer.from('BSA-key_123').toString('hex')
    expect(call?.options?.input).toBe(
      `add-generic-password -U -s ${SECRET_SERVICE} -a brave -X ${hex}\n`,
    )
  })

  it('fails when security reports an error, even if it exits cleanly', async () => {
    const { exec } = fakeExec({ code: 0, stderr: 'add-generic-password: returned -25299' })
    await expect(createMacKeychain(exec).set('brave', 'abcdefgh')).rejects.toMatchObject({
      code: 'tool_failed',
    })
  })

  it('refuses odd secret values and names before running anything', async () => {
    const { exec, calls } = fakeExec()
    const store = createMacKeychain(exec)
    await expect(store.set('brave', 'has space')).rejects.toMatchObject({ code: 'validation' })
    await expect(store.set('brave', '')).rejects.toMatchObject({ code: 'validation' })
    await expect(store.set('brave', 'a\nb')).rejects.toMatchObject({ code: 'validation' })
    await expect(store.get('Bad Name; rm')).rejects.toMatchObject({ code: 'validation' })
    await expect(store.remove('../x')).rejects.toMatchObject({ code: 'validation' })
    expect(calls).toHaveLength(0)
  })

  it('removes an item and treats a missing one as done', async () => {
    const gone = fakeExec({ code: 44, stderr: 'could not be found' })
    await createMacKeychain(gone.exec).remove('exa')
    expect(gone.calls[0]?.args).toEqual([
      'delete-generic-password',
      '-s',
      SECRET_SERVICE,
      '-a',
      'exa',
    ])
    const broken = fakeExec({ code: 1, stderr: 'denied' })
    await expect(createMacKeychain(broken.exec).remove('exa')).rejects.toMatchObject({
      code: 'tool_failed',
    })
  })
})

describe('choosing a store', () => {
  it('uses the keychain on macOS and "unsupported" elsewhere', async () => {
    const { exec, calls } = fakeExec()
    expect(createSecretStore('darwin', exec).supported).toBe(true)
    const other = createSecretStore('win32', exec)
    expect(other).toBe(unsupportedSecretStore)
    expect(await other.get('brave')).toBeUndefined()
    await expect(other.set('brave', 'abcdefgh')).rejects.toMatchObject({ code: 'unsupported' })
    await other.remove('brave')
    expect(calls).toHaveLength(0)
  })
})

describe('the read cache', () => {
  it('remembers a read for a while, then asks again', async () => {
    const { exec, calls } = fakeExec({ stdout: 'k\n' })
    let now = 0
    const store = cacheSecrets(createMacKeychain(exec), { now: () => now, ttlMs: 1000 })
    await store.get('brave')
    await store.get('brave')
    expect(calls).toHaveLength(1)
    now = 1500
    await store.get('brave')
    expect(calls).toHaveLength(2)
  })

  it('remembers "nothing" too, and forgets on set and remove', async () => {
    const { exec, calls } = fakeExec(
      { code: 44, stderr: 'could not be found' },
      'find-generic-password',
    )
    const store = cacheSecrets(createMacKeychain(exec), { now: () => 0 })
    expect(store.supported).toBe(true)
    await store.get('exa')
    await store.get('exa')
    expect(calls).toHaveLength(1)
    await store.set('exa', 'abcdefgh')
    await store.get('exa')
    await store.remove('exa')
    await store.get('exa')
    expect(calls.map((call) => call.args[0])).toEqual([
      'find-generic-password',
      '-i',
      'find-generic-password',
      'delete-generic-password',
      'find-generic-password',
    ])
  })
})
