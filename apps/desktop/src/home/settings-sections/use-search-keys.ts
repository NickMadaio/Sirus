import type { AppClient, SearchKeyProvider } from '@sirus/app-api'
import { useEffect, useState } from 'preact/hooks'

export type KeyFlags = Readonly<Partial<Record<SearchKeyProvider, boolean>>>

export interface SearchKeys {
  /** Which keys are saved; a provider is absent until the core has said. */
  readonly flags: KeyFlags
  readonly save: (provider: SearchKeyProvider, key: string) => Promise<void>
  readonly remove: (provider: SearchKeyProvider) => Promise<void>
}

type KeysClient = Pick<AppClient, 'searchKeys'>

/** Words for a key that could not be saved, naming the environment variable that still works. */
export function keyErrorMessage(caught: unknown, provider: SearchKeyProvider): string {
  const status = (caught as { status?: unknown } | null)?.status
  if (status === 501) {
    return `Saving keys is not available on this system yet. Set SIRUS_${provider.toUpperCase()}_API_KEY instead.`
  }
  return caught instanceof Error ? caught.message : 'The key was not saved. Try again.'
}

/** Which search keys are saved, read from the core. Only yes or no ever comes back, never a key. */
export function useSearchKeys(client: KeysClient | undefined): SearchKeys {
  const [flags, setFlags] = useState<KeyFlags>({})
  useEffect(() => {
    if (client === undefined) return
    let live = true
    void client.searchKeys.list().then(
      (rows) => {
        if (live) setFlags(Object.fromEntries(rows.map((row) => [row.provider, row.set])))
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [client])

  const record = (provider: SearchKeyProvider, set: boolean): void => {
    setFlags((current) => ({ ...current, [provider]: set }))
  }
  return {
    flags,
    save: async (provider, key) => {
      if (client === undefined) return
      try {
        await client.searchKeys.set(provider, key)
      } catch (caught) {
        throw new Error(keyErrorMessage(caught, provider), { cause: caught })
      }
      record(provider, true)
    },
    remove: async (provider) => {
      if (client === undefined) return
      await client.searchKeys.remove(provider)
      record(provider, false)
    },
  }
}
