import { resolveApproval, type ApprovalRequest, type ApprovalVerdict } from '@sirus/contracts'
import { z } from 'zod'
import { matchDenyList, type AppRef, type DenyList } from './deny-list.js'

/** `read` looks (snapshot, OCR, screenshot). `act` also clicks, types, scrolls and opens things. */
export const IntentSchema = z.enum(['read', 'act'])
export type Intent = z.infer<typeof IntentSchema>

/** `once` lasts for the session (until SIRUS quits); `always` is kept on disk until revoked. */
export const GrantDurationSchema = z.enum(['once', 'always'])
export type GrantDuration = z.infer<typeof GrantDurationSchema>

export const GrantSchema = z.strictObject({
  bundleId: z.string().min(1),
  name: z.string().min(1),
  duration: GrantDurationSchema,
  scope: IntentSchema,
})
export type Grant = z.infer<typeof GrantSchema>

export type AccessDecision =
  | { readonly action: 'allow'; readonly grant: Grant }
  | { readonly action: 'ask'; readonly request: ApprovalRequest }
  | { readonly action: 'deny'; readonly reason: string }

/** Whether a grant of `scope` lets SIRUS do `intent`. Act includes read. */
export function scopeCovers(scope: Intent, intent: Intent): boolean {
  return scope === 'act' || intent === 'read'
}

/** Prefer a lasting grant so a one-time grant is not spent when it is not needed. */
function pickGrant(app: AppRef, intent: Intent, grants: readonly Grant[]): Grant | undefined {
  const usable = grants.filter(
    (grant) => grant.bundleId === app.bundleId && scopeCovers(grant.scope, intent),
  )
  return usable.find((grant) => grant.duration === 'always') ?? usable[0]
}

const SAFE_ID = /[^A-Za-z0-9._-]/g

/** The id of the approval card for an app, stable so a verdict can be matched to it. */
export function accessRequestId(app: AppRef): string {
  return `app-access:${app.bundleId.replace(SAFE_ID, '_')}`.slice(0, 128)
}

/** How strict the chat is about sensitive actions (see `ComputerDeps.sensitiveAsks`). */
export type SensitiveLevel = 'all' | 'critical' | 'payments'

const STILL_ASKS: Readonly<Record<SensitiveLevel, string>> = {
  all: 'Send, delete, submit, pay and settings changes still ask every time.',
  critical: 'Payments and deleting things still ask every time.',
  payments: 'Payment buttons it can recognise still ask every time.',
}

/** "Allow SIRUS to use 'Mail'?" with read-only and act as items, once and always as scopes. */
export function buildAccessRequest(
  app: AppRef,
  intent: Intent,
  level: SensitiveLevel = 'all',
): ApprovalRequest {
  const wants = intent === 'act' ? 'click, type or scroll in' : 'look at'
  return {
    id: accessRequestId(app),
    title: `Allow SIRUS to use '${app.name}'?`,
    summary: `SIRUS wants to ${wants} ${app.name}. Choose how far it may go. Allowing it covers this session; "Always" remembers it.`,
    items: [
      {
        id: 'read',
        label: 'Read only: look at the window',
        detail: 'No clicks or typing.',
        risk: 'low',
      },
      {
        id: 'act',
        label: 'Read and act: click, type and scroll',
        detail: STILL_ASKS[level],
        risk: 'medium',
      },
    ],
    options: ['once', 'always'],
  }
}

/**
 * Decide whether SIRUS may use `app` for `intent`. A denied app is refused whatever grants exist.
 * Pure: it never records or spends a grant.
 */
export function decideAppAccess(
  app: AppRef,
  intent: Intent,
  grants: readonly Grant[],
  denyList: DenyList,
  level: SensitiveLevel = 'all',
): AccessDecision {
  const denied = matchDenyList(app, denyList)
  if (denied !== undefined) return { action: 'deny', reason: denied.reason }
  const grant = pickGrant(app, intent, grants)
  if (grant !== undefined) return { action: 'allow', grant }
  return { action: 'ask', request: buildAccessRequest(app, intent, level) }
}

/**
 * Turn the user's verdict on an access card into a grant, or undefined if they refused.
 * Approving `act` wins over `read`; the scope chosen is `always` only when they said so.
 */
export function grantFromVerdict(
  app: AppRef,
  request: ApprovalRequest,
  verdict: ApprovalVerdict,
): Grant | undefined {
  const approved = resolveApproval(request, verdict)
  const scope: Intent | undefined = approved.includes('act')
    ? 'act'
    : approved.includes('read')
      ? 'read'
      : undefined
  if (scope === undefined) return undefined
  const duration: GrantDuration = verdict.scope === 'always' ? 'always' : 'once'
  return { bundleId: app.bundleId, name: app.name, duration, scope }
}
