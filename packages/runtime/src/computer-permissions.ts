import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHelperClient, spawnHelperTransport, type HelperClient } from '@sirus/computer'
import type { ExecFn } from '@sirus/platform'
import { computerAvailability } from './computer-availability.js'
import { HELPER_MISSING_MESSAGE, discoverHelper } from './helper-discovery.js'
import { checkHelperTrust, realTrustDeps, type Trust } from './helper-trust.js'

export interface PermissionsLookup {
  /** The user turned on "use apps on this computer". */
  readonly enabled: boolean
  readonly platform: NodeJS.Platform
  readonly dataDir: string
  readonly env: Readonly<Record<string, string | undefined>>
  readonly helperPath?: string | undefined
  /** Where this module lives (a checkout is found relative to it). Default: the real one. */
  readonly moduleDir?: string
  readonly exists?: (path: string) => boolean
}

export interface PermissionsDeps extends PermissionsLookup {
  readonly exec: ExecFn
  /** Replaces the real process spawn (tests). */
  readonly connect?: (path: string) => HelperClient
  /** Replaces the safety check of the helper file (tests). */
  readonly trust?: (path: string) => Promise<Trust>
}

export type PermissionsReport =
  | { readonly status: 'unavailable'; readonly reason: string }
  | {
      readonly status: 'checked'
      readonly accessibility: boolean
      readonly screenRecording: boolean
    }

function locate(lookup: PermissionsLookup): string | undefined {
  return discoverHelper({
    explicit: lookup.helperPath,
    env: lookup.env,
    dataDir: lookup.dataDir,
    moduleDir: lookup.moduleDir ?? dirname(fileURLToPath(import.meta.url)),
    exists: lookup.exists ?? existsSync,
  })
}

/** Whether the native helper is installed. Looks at files only; starts nothing. */
export function isHelperInstalled(lookup: PermissionsLookup): boolean {
  return locate(lookup) !== undefined
}

/** Why a check cannot run, or undefined when it can. */
export function permissionsUnavailable(lookup: PermissionsLookup): string | undefined {
  const availability = computerAvailability(lookup.enabled, lookup.platform)
  if (!availability.available) return availability.reason
  return isHelperInstalled(lookup) ? undefined : HELPER_MISSING_MESSAGE
}

const spawnClient = (path: string): HelperClient =>
  createHelperClient({ transport: spawnHelperTransport(path) })

/**
 * Ask the helper which permissions macOS has granted. Only when computer use is on and the helper
 * is installed and trusted. It never asks for a permission: the request carries no `prompt`, so
 * macOS shows no dialog.
 */
export async function checkComputerPermissions(deps: PermissionsDeps): Promise<PermissionsReport> {
  const reason = permissionsUnavailable(deps)
  if (reason !== undefined) return { status: 'unavailable', reason }
  const path = locate(deps)
  if (path === undefined) return { status: 'unavailable', reason: HELPER_MISSING_MESSAGE }
  const trust = await (
    deps.trust ?? ((file) => checkHelperTrust(file, realTrustDeps(deps.exec, deps.platform)))
  )(path)
  if (!trust.ok) {
    return { status: 'unavailable', reason: `The helper was not started because ${trust.reason}.` }
  }
  const client = (deps.connect ?? spawnClient)(path)
  try {
    const result = await client.call('permissions', {})
    return {
      status: 'checked',
      accessibility: result.accessibility,
      screenRecording: result.screenRecording,
    }
  } catch {
    return { status: 'unavailable', reason: 'The helper did not answer. Try again in a moment.' }
  } finally {
    client.close()
  }
}
