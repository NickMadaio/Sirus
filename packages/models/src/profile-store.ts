import { createHash, randomUUID } from 'node:crypto'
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

/** What OpenAI-compatible runtimes report in place of a content digest. */
export const UNKNOWN_DIGEST = 'unknown'

export interface ProfileKeyInput {
  readonly digest: string
  readonly runtimeId: string
  /** The model name; only used when the runtime reports no digest. */
  readonly model: string
}

const MAX_KEY_PART = 48

/** Letters, digits, `_`, `.` and `-` only; everything else becomes `-`. */
function sanitize(text: string): string {
  const clean = text.replace(/[^A-Za-z0-9_.]+/g, '-').replace(/^[-.]+/, '')
  return clean === '' ? 'x' : clean
}

/** A short hash, so two names that sanitize or truncate alike still get their own file. */
const shortHash = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 8)

/**
 * The file key of a profile. A real digest is the key. Runtimes that report no
 * digest would all share `unknown.json`, so they are keyed `<runtimeId>__<model>`
 * (sanitized, with a short hash of the exact pair when anything had to change).
 */
export function profileKey(input: ProfileKeyInput): string {
  if (input.digest !== UNKNOWN_DIGEST) return input.digest
  const runtime = sanitize(input.runtimeId).slice(0, MAX_KEY_PART)
  const model = sanitize(input.model).slice(0, MAX_KEY_PART)
  const plain = `${input.runtimeId}__${input.model}` === `${runtime}__${model}`
  return plain
    ? `${runtime}__${model}`
    : `${runtime}__${model}-${shortHash(`${input.runtimeId}|${input.model}`)}`
}

export interface ProfileStore {
  /** The stored profile for this key (see `profileKey`), `undefined` if none. Throws `validation` if invalid. */
  read(key: string): Promise<ModelProfile | undefined>
  /** Validate, then write atomically (temp file, then rename) under the profile's own key. */
  write(profile: ModelProfile): Promise<void>
  /** The profile only if it exists, parses and is not stale; otherwise `undefined` (re-probe). */
  readFresh(ref: ProfileKeyInput): Promise<ModelProfile | undefined>
}

/** Stale when the probe changed since the profile was made, or it describes another digest. */
export function isStale(profile: ModelProfile, currentDigest: string): boolean {
  return profile.probeVersion !== PROBE_VERSION || profile.digest !== currentDigest
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

export function createProfileStore(dir: string): ProfileStore {
  const pathFor = (key: string): string => join(dir, profileFileName(key))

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
    const target = pathFor(profileKey(valid))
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

  async function readFresh(ref: ProfileKeyInput): Promise<ModelProfile | undefined> {
    try {
      const profile = await read(profileKey(ref))
      return profile && !isStale(profile, ref.digest) ? profile : undefined
    } catch {
      return undefined
    }
  }

  return { read, write, readFresh }
}
