import { SirusError } from '@sirus/contracts'
import type { SecretStore } from '@sirus/platform'

export interface FakeSecrets extends SecretStore {
  /** Everything saved, for a test to look at. */
  readonly saved: () => Readonly<Record<string, string>>
}

/** A keychain in memory, for tests. */
export function createFakeSecrets(supported = true): FakeSecrets {
  let data: Readonly<Record<string, string>> = {}
  return {
    supported,
    saved: () => data,
    get: (account) => Promise.resolve(data[account]),
    set: (account, value) => {
      if (!supported) return Promise.reject(new SirusError('unsupported', 'No keychain here.'))
      data = { ...data, [account]: value }
      return Promise.resolve()
    },
    remove: (account) => {
      data = Object.fromEntries(Object.entries(data).filter(([name]) => name !== account))
      return Promise.resolve()
    },
  }
}
