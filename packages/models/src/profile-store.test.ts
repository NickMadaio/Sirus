import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { profileFileName } from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PROBE_VERSION } from './probe-version.js'
import { createProfileStore, isStale } from './profile-store.js'

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-profiles-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const fresh = (patch = {}) => sampleProfile({ probeVersion: PROBE_VERSION, ...patch })

describe('createProfileStore', () => {
  it('round-trips a profile under profiles/<digest>.json', async () => {
    const store = createProfileStore(join(dir, 'profiles'))
    const profile = fresh()
    await store.write(profile)
    expect(await store.read(profile.digest)).toEqual(profile)
    expect(await readdir(join(dir, 'profiles'))).toEqual([profileFileName(profile.digest)])
  })

  it('returns undefined for a missing profile', async () => {
    expect(await createProfileStore(dir).read('abc123')).toBeUndefined()
  })

  it('leaves no temp files behind and overwrites cleanly', async () => {
    const store = createProfileStore(dir)
    await store.write(fresh())
    await store.write(fresh({ tokensPerSec: 99 }))
    const files = await readdir(dir)
    expect(files).toHaveLength(1)
    expect((await store.read(fresh().digest))?.tokensPerSec).toBe(99)
  })

  it('rejects an invalid profile before touching disk', async () => {
    const store = createProfileStore(dir)
    await expect(store.write({ ...fresh(), argAccuracy: 7 })).rejects.toMatchObject({
      code: 'validation',
    })
    expect(await readdir(dir)).toEqual([])
  })

  it('cleans up the temp file if the rename fails', async () => {
    const store = createProfileStore(dir)
    const profile = fresh()
    await writeFile(join(dir, profileFileName(profile.digest)), 'x')
    const { mkdir } = await import('node:fs/promises')
    await rm(join(dir, profileFileName(profile.digest)))
    await mkdir(join(dir, profileFileName(profile.digest)))
    await expect(store.write(profile)).rejects.toBeDefined()
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('throws a validation error for a corrupt or invalid file', async () => {
    const store = createProfileStore(dir)
    const digest = fresh().digest
    await writeFile(join(dir, profileFileName(digest)), '{not json')
    await expect(store.read(digest)).rejects.toMatchObject({ code: 'validation' })
    await writeFile(join(dir, profileFileName(digest)), JSON.stringify({ model: 'x' }))
    await expect(store.read(digest)).rejects.toMatchObject({ code: 'validation' })
  })

  it('rethrows read errors that are not "missing"', async () => {
    const store = createProfileStore(dir)
    const digest = fresh().digest
    const { mkdir } = await import('node:fs/promises')
    await mkdir(join(dir, profileFileName(digest)))
    await expect(store.read(digest)).rejects.toBeDefined()
  })

  it('writes pretty JSON ending in a newline', async () => {
    const store = createProfileStore(dir)
    const profile = fresh()
    await store.write(profile)
    const text = await readFile(join(dir, profileFileName(profile.digest)), 'utf8')
    expect(text.endsWith('}\n')).toBe(true)
  })
})

describe('staleness', () => {
  it('is stale when the probe version changed', () => {
    const profile = fresh({ probeVersion: PROBE_VERSION + 1 })
    expect(isStale(profile, profile.digest)).toBe(true)
  })

  it('is stale when the digest differs', () => {
    expect(isStale(fresh(), 'another-digest')).toBe(true)
  })

  it('is fresh when both match', () => {
    expect(isStale(fresh(), fresh().digest)).toBe(false)
  })

  it('readFresh returns only fresh, valid profiles', async () => {
    const store = createProfileStore(dir)
    const profile = fresh()
    expect(await store.readFresh(profile.digest)).toBeUndefined()
    await store.write(profile)
    expect(await store.readFresh(profile.digest)).toEqual(profile)
    await store.write(fresh({ probeVersion: PROBE_VERSION + 1 }))
    expect(await store.readFresh(profile.digest)).toBeUndefined()
    await writeFile(join(dir, profileFileName(profile.digest)), 'garbage')
    expect(await store.readFresh(profile.digest)).toBeUndefined()
  })

  it('readFresh treats a file whose digest field disagrees as stale', async () => {
    const store = createProfileStore(dir)
    const other = fresh({ digest: 'other-digest' })
    await writeFile(join(dir, profileFileName(fresh().digest)), JSON.stringify(other))
    expect(await store.readFresh(fresh().digest)).toBeUndefined()
  })
})
