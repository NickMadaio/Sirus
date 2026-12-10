import { SirusError } from '@sirus/contracts'
import { resolveFrontmost, type FrontApp } from './app-access.js'
import type { ComputerDeps } from './computer-runtime.js'
import type { AppBroker } from './grant-store.js'
import { denyReason } from './deny-list.js'

/** What a bound read needs: the helper and the deny list. Viewing the screen has no grants. */
export type BoundDeps = Pick<ComputerDeps, 'helper'> & {
  readonly broker: Pick<AppBroker, 'denyList'>
}

/** The frontmost app is no longer the one the user approved, so nothing was read from it. */
export class AppChangedError extends SirusError {
  readonly now: string

  constructor(approved: string, now: string, denied: boolean) {
    super(
      denied ? 'policy_denied' : 'tool_failed',
      `the frontmost app changed from ${approved} to ${now}; the result was discarded`,
    )
    this.name = 'AppChangedError'
    this.now = now
  }
}

/** Resolve the frontmost app again; throw if it is another app, or now off limits. */
export async function assertStillFront(
  deps: BoundDeps,
  approved: FrontApp,
  signal: AbortSignal,
): Promise<void> {
  const now = await resolveFrontmost(deps, signal)
  const denied = denyReason(now, deps.broker.denyList)
  if (denied !== undefined) throw new AppChangedError(approved.name, now.name, true)
  if (now.pid !== approved.pid || now.bundleId !== approved.bundleId) {
    throw new AppChangedError(approved.name, now.name, false)
  }
}

/**
 * Run one read of the approved app and keep the result only if the same app was frontmost
 * right before and right after, and the helper says it read that app's pid.
 */
export async function readBound<T extends { readonly pid: number }>(
  deps: BoundDeps,
  approved: FrontApp,
  signal: AbortSignal,
  read: () => Promise<T>,
): Promise<T> {
  await assertStillFront(deps, approved, signal)
  const result = await read()
  if (result.pid !== approved.pid) {
    throw new AppChangedError(approved.name, `process ${String(result.pid)}`, false)
  }
  await assertStillFront(deps, approved, signal)
  return result
}

export type FollowUp = { readonly ok: true } | { readonly ok: false; readonly now: string }

/** Before reading again after an action: is it still the approved app, and still allowed? */
export async function checkFollowUp(
  deps: BoundDeps,
  approved: FrontApp,
  signal: AbortSignal,
): Promise<FollowUp> {
  try {
    await assertStillFront(deps, approved, signal)
    return { ok: true }
  } catch (error) {
    if (error instanceof AppChangedError) return { ok: false, now: error.now }
    throw error
  }
}
