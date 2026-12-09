import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { profileFileName } from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PROBE_VERSION } from './probe-version.js'
import type { ModelProfile } from '@sirus/contracts'
import { createProfileStore, isStale, profileKey, UNKNOWN_DIGEST } from './profile-store.js'

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-profiles-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const refOf = (profile: ModelProfile) => ({
  digest: profile.digest,
  runtimeId: profile.runtimeId,
  model: profile.model,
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
    expect(await store.readFresh(refOf(profile))).toBeUndefined()
    await store.write(profile)
    expect(await store.readFresh(refOf(profile))).toEqual(profile)
    await store.write(fresh({ probeVersion: PROBE_VERSION + 1 }))
    expect(await store.readFresh(refOf(profile))).toBeUndefined()
    await writeFile(join(dir, profileFileName(profile.digest)), 'garbage')
    expect(await store.readFresh(refOf(profile))).toBeUndefined()
  })

  it('readFresh treats a file whose digest field disagrees as stale', async () => {
    const store = createProfileStore(dir)
    const other = fresh({ digest: 'other-digest' })
    await writeFile(join(dir, profileFileName(fresh().digest)), JSON.stringify(other))
    expect(await store.readFresh(refOf(fresh()))).toBeUndefined()
  })
})

describe('profiles for runtimes with no digest', () => {
  const openai = (model: string, runtimeId = 'llama-server') =>
    fresh({ digest: UNKNOWN_DIGEST, runtimeKind: 'openai-compatible', runtimeId, model })

  it('uses the digest as the key when the runtime reports one', () => {
    expect(profileKey(refOf(fresh()))).toBe(fresh().digest)
  })

  it('keys a digest-less profile by runtime id and model, not unknown.json', () => {
    expect(profileKey(refOf(openai('qwen3-8b')))).toBe('llama-server__qwen3-8b')
  })

  it('sanitizes the model name into a safe file key', () => {
    const key = profileKey(refOf(openai('unsloth/Qwen3 30B:Q4_K_M')))
    expect(key).toMatch(/^llama-server__unsloth-Qwen3-30B-Q4_K_M-[0-9a-f]{8}$/)
    expect(profileFileName(key)).toMatch(/\.json$/)
  })

  it('keeps names that sanitize alike apart, and caps the length', () => {
    const a = profileKey(refOf(openai('a/b')))
    const b = profileKey(refOf(openai('a:b')))
    expect(a).not.toBe(b)
    expect(profileKey(refOf(openai('m'.repeat(300)))).length).toBeLessThanOrEqual(128)
  })

  it('stores two digest-less models separately and reads them back fresh', async () => {
    const store = createProfileStore(dir)
    const one = openai('model-one')
    const two = openai('model-two')
    await store.write(one)
    await store.write(two)
    expect((await readdir(dir)).sort()).toEqual([
      'llama-server__model-one.json',
      'llama-server__model-two.json',
    ])
    expect(await store.readFresh(refOf(one))).toEqual(one)
    expect(await store.readFresh(refOf(two))).toEqual(two)
    expect(await store.readFresh(refOf(openai('model-three')))).toBeUndefined()
  })

  it('does not mix runtimes that serve the same model name', async () => {
    const store = createProfileStore(dir)
    await store.write(openai('m', 'lm-studio'))
    expect(await store.readFresh(refOf(openai('m', 'llama-server')))).toBeUndefined()
  })
})
