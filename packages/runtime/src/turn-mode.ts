import { DEFAULT_PERMISSION_MODE, type PermissionMode } from '@sirus/contracts'
import type { SirusCoreConfig } from './config.js'
import type { ScopedTools } from './assemble.js'
import type { SessionRecord } from './session-store.js'

/** The line plan mode adds to the system prompt. */
export const PLAN_MODE_PROMPT =
  "Plan only: don't change anything. Investigate, then reply with a numbered plan and wait."

/** The mode a turn runs in: the chat's own, else the default from settings, else `smart`. */
export function modeForTurn(
  session: Pick<SessionRecord, 'mode'>,
  config: Pick<SirusCoreConfig, 'permissions'>,
): PermissionMode {
  return session.mode ?? config.permissions?.defaultMode ?? DEFAULT_PERMISSION_MODE
}

/** The turn's tools with the policy gate that has the turn's mode on top. */
export function scopedForMode(scoped: ScopedTools, mode: PermissionMode): ScopedTools {
  return { ...scoped, policy: scoped.policyFor(mode) }
}

/** Plan mode's extra prompt line; every other mode adds nothing. */
export function modePrompt(mode: PermissionMode): readonly string[] {
  return mode === 'plan' ? [PLAN_MODE_PROMPT] : []
}
