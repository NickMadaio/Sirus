import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ModelProfileSchema,
  parseContract,
  profileFileName,
  SirusError,
  type ModelProfile,
} from '@sirus/contracts'
import { PROBE_VERSION } from './probe-version.js'

export interface ProfileStore {
  /** The stored profile, `undefined` if none. Throws a `validation` error if the file is invalid. */
  read(digest: string): Promise<ModelProfile | undefined>
  /** Validate, then write atomically (temp file, then rename). */
  write(profile: ModelProfile): Promise<void>
  /** The profile only if it exists, parses and is not stale; otherwise `undefined` (re-probe). */
  readFresh(digest: string): Promise<ModelProfile | undefined>
}

/** Stale when the probe changed since the profile was made, or it describes another digest. */
export function isStale(profile: ModelProfile, currentDigest: string): boolean {
  return profile.probeVersion !== PROBE_VERSION || profile.digest !== currentDigest
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

export function createProfileStore(dir: string): ProfileStore {
  const pathFor = (digest: string): string => join(dir, profileFileName(digest))

  async function read(digest: string): Promise<ModelProfile | undefined> {
    let text: string
    try {
      text = await readFile(pathFor(digest), 'utf8')
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch (cause) {
      throw new SirusError('validation', `Profile ${digest} is not valid JSON`, { cause })
    }
    return parseContract(ModelProfileSchema, json, `profile ${digest}`)
  }

  async function write(profile: ModelProfile): Promise<void> {
    const valid = parseContract(ModelProfileSchema, profile, 'model profile')
    const target = pathFor(valid.digest)
    const temp = `${target}.${randomUUID()}.tmp`
    await mkdir(dir, { recursive: true })
    try {
      await writeFile(temp, `${JSON.stringify(valid, null, 2)}\n`, 'utf8')
      await rename(temp, target)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  }

  async function readFresh(digest: string): Promise<ModelProfile | undefined> {
    try {
      const profile = await read(digest)
      return profile && !isStale(profile, digest) ? profile : undefined
    } catch {
      return undefined
    }
  }

  return { read, write, readFresh }
}
