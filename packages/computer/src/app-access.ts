import {
  askApproval,
  isSirusError,
  SirusError,
  toolError,
  type ApprovalRequest,
  type ToolContext,
  type ToolResult,
} from '@sirus/contracts'
import {
  grantFromVerdict,
  type AccessDecision,
  type Grant,
  type Intent,
} from './app-permissions.js'
import { denyReason, normalizeAppName, type AppRef } from './deny-list.js'
import type { ComputerDeps } from './computer-runtime.js'
import { OWN_APP_MESSAGE, isOwnApp } from './own-app.js'
import { whileAsking } from './waiting.js'
import type { AppBroker } from './grant-store.js'
import { HelperError } from './helper-client.js'
import { permissionMessage } from './permission-message.js'
import {
  classifyAction,
  type ActionDescription,
  type SensitiveCategory,
} from './sensitive-actions.js'

/** The frontmost app with its process id: what every read is bound to. */
export interface FrontApp extends AppRef {
  readonly pid: number
}

/**
 * The frontmost app and its window title. The title is optional (it needs Accessibility) and is
 * dropped when it belongs to a different app than the frontmost one, so a stale title never
 * vouches for the wrong window.
 */
export async function resolveFrontmost(
  deps: Pick<ComputerDeps, 'helper'>,
  signal?: AbortSignal,
): Promise<FrontApp> {
  const options = signal === undefined ? undefined : { signal }
  const front = await deps.helper.call('frontmost', {}, options)
  const title = await deps.helper.call('window_title', {}, options).catch(() => undefined)
  const sameApp =
    title !== undefined && normalizeAppName(title.app) === normalizeAppName(front.name)
  const windowTitle = sameApp ? (title.title ?? undefined) : undefined
  return {
    bundleId: front.bundleId,
    name: front.name,
    pid: front.pid,
    ...(windowTitle === undefined ? {} : { windowTitle }),
  }
}

/** Report a helper failure as a tool error the model can read. */
export function helperFailure(action: string, error: unknown): ToolResult<never> {
  const blocked = error instanceof HelperError ? permissionMessage(error.helperCode) : undefined
  if (blocked !== undefined) return toolError('policy_denied', blocked)
  if (error instanceof SirusError) {
    return toolError(error.code, `Could not ${action}: ${error.message}`)
  }
  const detail = error instanceof Error ? error.message : String(error)
  return toolError('tool_failed', `Could not ${action}: ${detail}`)
}

export type Gate =
  | { readonly allowed: true; readonly grant: Grant }
  | { readonly allowed: false; readonly result: ToolResult<never> }

function refuse(code: 'policy_denied', message: string): Gate {
  return { allowed: false, result: toolError(code, message) }
}

async function askForAccess(
  deps: ComputerDeps,
  app: AppRef,
  request: ApprovalRequest,
  signal: AbortSignal,
): Promise<Grant | undefined> {
  const { verdict } = await askApproval(deps.ask, request, signal)
  const grant = grantFromVerdict(app, request, verdict)
  if (grant === undefined) return undefined
  await deps.broker.store.grant(app, grant.duration, grant.scope, deps.session)
  return grant
}

/** The broker's decision, with the fail-closed browser rule and SIRUS itself on top. */
function decideFor(deps: ComputerDeps, app: AppRef, intent: Intent): AccessDecision {
  if (isOwnApp(app)) return { action: 'deny', reason: OWN_APP_MESSAGE }
  const denied = denyReason(app, deps.broker.denyList)
  if (denied !== undefined) return { action: 'deny', reason: denied.reason }
  return deps.broker.decide(app, intent, deps.sensitiveAsks ?? 'all', deps.session)
}

/** How a card ended, shared by every call that was waiting on it. */
type Answer =
  { readonly kind: 'answered'; readonly given: Grant | undefined } | { readonly kind: 'cancelled' }

/** The card for each app and chat that is being asked about right now, so a second call joins it. */
const pendingAsks = new WeakMap<AppBroker, Map<string, Promise<Answer>>>()

async function ask(
  deps: ComputerDeps,
  app: AppRef,
  request: ApprovalRequest,
  signal: AbortSignal,
): Promise<Answer> {
  try {
    return { kind: 'answered', given: await askForAccess(deps, app, request, signal) }
  } catch (error) {
    if (signal.aborted || (isSirusError(error) && error.code === 'cancelled')) {
      return { kind: 'cancelled' }
    }
    throw error
  }
}

/** The answer, or undefined when `signal` (a caller's own) aborts first; only that caller leaves. */
function untilAborted(wait: Promise<Answer>, signal: AbortSignal): Promise<Answer | undefined> {
  if (signal.aborted) return Promise.resolve(undefined)
  return new Promise((resolve, reject) => {
    const leave = (): void => {
      resolve(undefined)
    }
    signal.addEventListener('abort', leave, { once: true })
    wait.then(
      (answer) => {
        signal.removeEventListener('abort', leave)
        resolve(answer)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', leave)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}

/**
 * The user's answer for `app`. Only one card per app and chat is ever open: a call that needs
 * the app while its card is open waits on that same card. The call that opened it is the one
 * whose cancel closes it; a joiner that is cancelled only stops waiting itself.
 */
function answerFor(
  deps: ComputerDeps,
  app: AppRef,
  request: ApprovalRequest,
  signal: AbortSignal,
): Promise<Answer | undefined> {
  const open = pendingAsks.get(deps.broker) ?? new Map<string, Promise<Answer>>()
  pendingAsks.set(deps.broker, open)
  const key = `${deps.session ?? ''}\u0000${app.bundleId}`
  const joined = open.get(key)
  if (joined !== undefined) return untilAborted(joined, signal)
  const asking = ask(deps, app, request, signal).finally(() => {
    open.delete(key)
  })
  open.set(key, asking)
  return asking
}

const cancelled = (app: AppRef): Gate => ({
  allowed: false,
  result: toolError(
    'cancelled',
    `The wait for the user was cancelled, so SIRUS did not use ${app.name}.`,
  ),
})

/**
 * Ask the broker whether SIRUS may use `app` for `intent`, asking the user the first time.
 * An approval covers the rest of the chat. A denied app is refused before anything is read
 * from it, and so is SIRUS itself. When the chat has been told not to ask, the call is allowed
 * without storing anything. The wait for an answer does not count against the tool's time limit.
 */
export async function requireAppAccess(
  deps: ComputerDeps,
  app: AppRef,
  intent: Intent,
  ctx: Pick<ToolContext, 'signal' | 'pauseTimeout'>,
): Promise<Gate> {
  const first = decideFor(deps, app, intent)
  if (first.action === 'allow') return { allowed: true, grant: first.grant }
  if (first.action === 'deny') {
    return refuse('policy_denied', `SIRUS will not use ${app.name}: ${first.reason}`)
  }
  if (deps.autoGrant === true) {
    // Allowed for this call only: nothing is remembered, so no other chat inherits it.
    return {
      allowed: true,
      grant: { bundleId: app.bundleId, name: app.name, duration: 'once', scope: 'act' },
    }
  }
  const answer = await whileAsking(ctx, () => answerFor(deps, app, first.request, ctx.signal))
  if (answer === undefined || answer.kind === 'cancelled') return cancelled(app)
  if (answer.given === undefined) {
    return refuse('policy_denied', `The user did not allow SIRUS to use ${app.name}.`)
  }
  const second = decideFor(deps, app, intent)
  if (second.action === 'allow') return { allowed: true, grant: second.grant }
  const why =
    intent === 'act'
      ? 'The user allowed read-only access, but this needs permission to act.'
      : 'Access was not granted.'
  return refuse('policy_denied', `${why} (${app.name})`)
}

function sensitiveRequest(app: AppRef, reason: string, callId: string): ApprovalRequest {
  return {
    id: `sensitive:${callId}`.slice(0, 128),
    title: `Allow this action in '${app.name}'?`,
    summary: `${reason}. This always needs your OK, even when SIRUS may act in ${app.name}.`,
    items: [{ id: 'go', label: reason, risk: 'high' }],
    options: ['once'],
    callId,
  }
}

/** Which categories ask at each level: the strictest asks about all of them. */
function asksAt(level: 'all' | 'critical' | 'payments', category: SensitiveCategory | undefined) {
  if (level === 'all') return true
  if (level === 'critical') return category === 'pay' || category === 'delete'
  return category === 'pay'
}

/** What still asks every time, whatever was granted: all of it, only paying and deleting, or only paying. */
export async function confirmIfSensitive(
  deps: ComputerDeps,
  action: ActionDescription,
  ctx: ToolContext,
): Promise<ToolResult<never> | undefined> {
  const verdict = classifyAction(action)
  if (!verdict.sensitive) return undefined
  if (!asksAt(deps.sensitiveAsks ?? 'all', verdict.category)) return undefined
  const request = sensitiveRequest(
    action.app,
    verdict.reason ?? 'This action has consequences',
    ctx.callId,
  )
  const { approvedItemIds } = await whileAsking(ctx, () =>
    askApproval(deps.ask, request, ctx.signal),
  )
  if (approvedItemIds.includes('go')) return undefined
  return toolError(
    'policy_denied',
    `The user did not approve this action: ${verdict.reason ?? 'sensitive action'}.`,
  )
}
