import { SirusError } from '@sirus/contracts'
import { z } from 'zod'
import {
  GrantSchema,
  decideAppAccess,
  type SensitiveLevel,
  scopeCovers,
  type AccessDecision,
  type Grant,
  type GrantDuration,
  type Intent,
} from './app-permissions.js'
import { matchDenyList, type AppRef, type DenyList } from './deny-list.js'

/** Where lasting grants live. The caller supplies a file, a keychain, or a test double. */
export interface GrantPersistence {
  read(): Promise<unknown>
  write(data: unknown): Promise<void>
}

const GrantFileSchema = z.strictObject({
  version: z.literal(1),
  grants: z.array(GrantSchema.extend({ duration: z.literal('always') })),
})

export interface GrantStore {
  /** Everything currently granted: lasting grants plus this session's grants. */
  grants(): readonly Grant[]
  /** A message when the saved file could not be read and SIRUS started with no grants. */
  readonly loadWarning: string | undefined
  grant(app: AppRef, duration: GrantDuration, scope: Intent): Promise<Grant>
  /** Take back one session grant. Lasting grants are untouched. */
  consume(grant: Grant): void
  revoke(bundleId: string): Promise<void>
}

export interface GrantStoreOptions {
  readonly persistence: GrantPersistence
  readonly denyList: DenyList
}

export async function createGrantStore(options: GrantStoreOptions): Promise<GrantStore> {
  const { persistence, denyList } = options
  let lasting: readonly Grant[] = []
  let onetime: readonly Grant[] = []
  let loadWarning: string | undefined

  try {
    const raw = await persistence.read()
    if (raw !== undefined && raw !== null) {
      const parsed = GrantFileSchema.safeParse(raw)
      if (parsed.success) lasting = parsed.data.grants
      else loadWarning = 'The saved app permissions were unreadable, so none were applied.'
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    loadWarning = `Could not read the saved app permissions (${detail}); none were applied.`
  }

  const save = (): Promise<void> => persistence.write({ version: 1, grants: lasting })

  return {
    loadWarning,
    grants: () => [...lasting, ...onetime],
    async grant(app, duration, scope) {
      const denied = matchDenyList(app, denyList)
      if (denied !== undefined) {
        throw new SirusError('policy_denied', `${app.name} can never be granted: ${denied.reason}`)
      }
      const grant: Grant = { bundleId: app.bundleId, name: app.name, duration, scope }
      if (duration === 'once') {
        onetime = [...onetime, grant]
        return grant
      }
      lasting = [...lasting.filter((g) => g.bundleId !== app.bundleId), grant]
      await save()
      return grant
    },
    consume(grant) {
      if (grant.duration !== 'once') return
      const index = onetime.findIndex(
        (g) => g.bundleId === grant.bundleId && scopeCovers(g.scope, grant.scope),
      )
      if (index >= 0) onetime = onetime.filter((_, i) => i !== index)
    },
    async revoke(bundleId) {
      lasting = lasting.filter((g) => g.bundleId !== bundleId)
      onetime = onetime.filter((g) => g.bundleId !== bundleId)
      await save()
    },
  }
}

/** The store plus the deny list: one object the tools ask "may I?". */
export interface AppBroker {
  decide(app: AppRef, intent: Intent, level?: SensitiveLevel): AccessDecision
  readonly store: GrantStore
  readonly denyList: DenyList
}

export function createAppBroker(store: GrantStore, denyList: DenyList): AppBroker {
  return {
    store,
    denyList,
    decide: (app, intent, level) => decideAppAccess(app, intent, store.grants(), denyList, level),
  }
}
