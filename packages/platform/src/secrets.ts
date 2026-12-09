import { SirusError } from '@sirus/contracts'
import type { ExecFn } from './types.js'

/** The keychain service every SIRUS secret is filed under; the account says which secret. */
export const SECRET_SERVICE = 'app.sirus.desktop'

const SECURITY = '/usr/bin/security'
const ACCOUNT = /^[a-z][a-z0-9._-]{0,63}$/
/** API keys are printable ASCII without spaces; anything else is not a key. */
const SECRET_VALUE = /^[\x21-\x7e]{1,512}$/
/** `security` exits 44 when no such item exists (errSecItemNotFound, -25300). */
const NOT_FOUND_CODE = 44

/**
 * Secrets live in the operating system's keychain and nowhere else. Where there is no keychain
 * support yet, `supported` is false, reads find nothing and `set` says `unsupported`, so callers
 * fall back to environment variables.
 */
export interface SecretStore {
  readonly supported: boolean
  get(account: string): Promise<string | undefined>
  set(account: string, value: string): Promise<void>
  remove(account: string): Promise<void>
}

function checkAccount(account: string): void {
  if (!ACCOUNT.test(account)) throw new SirusError('validation', 'That is not a valid secret name.')
}

function toHex(value: string): string {
  return Buffer.from(value, 'utf8').toString('hex')
}

function notFound(code: number | null, stderr: string): boolean {
  return code === NOT_FOUND_CODE || /could not be found|-25300/.test(stderr)
}

function failure(action: string, stderr: string): SirusError {
  const detail = stderr.trim().split('\n')[0] ?? ''
  return new SirusError('tool_failed', `The keychain would not ${action}. ${detail}`.trim())
}

/** A store for systems without keychain support yet. */
export const unsupportedSecretStore: SecretStore = {
  supported: false,
  get: () => Promise.resolve(undefined),
  set: () =>
    Promise.reject(
      new SirusError('unsupported', 'Saving keys is not available on this system yet.'),
    ),
  remove: () => Promise.resolve(),
}

/**
 * The macOS keychain through `/usr/bin/security`, always as argv and never through a shell.
 * Writing is the one place a secret travels: `security -i` reads its commands from stdin, so the
 * key goes in a pipe (as hex, so no quoting can go wrong) and never shows in the process list the
 * way `-w <key>` would. Plain `-w` with no value prompts on the terminal, which a background
 * server does not have.
 */
export function createMacKeychain(exec: ExecFn): SecretStore {
  return {
    supported: true,
    async get(account) {
      checkAccount(account)
      const args = ['find-generic-password', '-s', SECRET_SERVICE, '-a', account, '-w']
      const { code, stdout, stderr } = await exec(SECURITY, args)
      if (code === 0) return stdout.replace(/\r?\n$/, '')
      if (notFound(code, stderr)) return undefined
      throw failure('be read', stderr)
    },
    async set(account, value) {
      checkAccount(account)
      if (!SECRET_VALUE.test(value)) {
        throw new SirusError('validation', 'That key has characters a key should not have.')
      }
      const command = `add-generic-password -U -s ${SECRET_SERVICE} -a ${account} -X ${toHex(value)}\n`
      const { code, stderr } = await exec(SECURITY, ['-i'], { input: command })
      if (code !== 0 || /returned -\d+/.test(stderr)) throw failure('save it', stderr)
    },
    async remove(account) {
      checkAccount(account)
      const args = ['delete-generic-password', '-s', SECRET_SERVICE, '-a', account]
      const { code, stderr } = await exec(SECURITY, args)
      if (code !== 0 && !notFound(code, stderr)) throw failure('remove it', stderr)
    },
  }
}

/** The store for this system: the keychain on macOS, "unsupported" elsewhere for now. */
export function createSecretStore(platform: NodeJS.Platform, exec: ExecFn): SecretStore {
  return platform === 'darwin' ? createMacKeychain(exec) : unsupportedSecretStore
}

export interface SecretCacheOptions {
  readonly now: () => number
  /** How long a read is remembered. Default 30 seconds. */
  readonly ttlMs?: number
}

/** Remember reads in memory for a short while, so a search does not ask the keychain each time. */
export function cacheSecrets(store: SecretStore, options: SecretCacheOptions): SecretStore {
  const ttl = options.ttlMs ?? 30_000
  const seen = new Map<string, { readonly value: string | undefined; readonly at: number }>()
  return {
    supported: store.supported,
    async get(account) {
      const hit = seen.get(account)
      if (hit !== undefined && options.now() - hit.at < ttl) return hit.value
      const value = await store.get(account)
      seen.set(account, { value, at: options.now() })
      return value
    },
    async set(account, value) {
      seen.delete(account)
      await store.set(account, value)
    },
    async remove(account) {
      seen.delete(account)
      await store.remove(account)
    },
  }
}
