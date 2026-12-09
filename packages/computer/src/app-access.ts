import {
  askApproval,
  SirusError,
  toolError,
  type ApprovalRequest,
  type ToolContext,
  type ToolResult,
} from '@sirus/contracts'
import { grantFromVerdict, type Grant, type Intent } from './app-permissions.js'
import type { AppRef } from './deny-list.js'
import type { ComputerDeps } from './computer-runtime.js'
import { classifyAction, type ActionDescription } from './sensitive-actions.js'

/** The frontmost app and its window title (the title is optional; it needs Accessibility). */
export async function resolveFrontmost(deps: ComputerDeps): Promise<AppRef> {
  const front = await deps.helper.call('frontmost', {})
  const title = await deps.helper.call('window_title', {}).catch(() => undefined)
  const windowTitle = title?.title ?? undefined
  return {
    bundleId: front.bundleId,
    name: front.name,
    ...(windowTitle === undefined ? {} : { windowTitle }),
  }
}

/** Report a helper failure as a tool error the model can read. */
export function helperFailure(action: string, error: unknown): ToolResult<never> {
  if (error instanceof SirusError) {
    return toolError(error.code, `Could not ${action}: ${error.message}`)
  }
  const detail = error instanceof Error ? error.message : String(error)
  return toolError('tool_failed', `Could not ${action}: ${detail}`)
}

type Gate =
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
  await deps.broker.store.grant(app, grant.duration, grant.scope)
  return grant
}

/**
 * Ask the broker whether SIRUS may use `app` for `intent`, asking the user the first time.
 * A denied app is refused before anything is read from it.
 */
export async function requireAppAccess(
  deps: ComputerDeps,
  app: AppRef,
  intent: Intent,
  signal: AbortSignal,
): Promise<Gate> {
  const first = deps.broker.decide(app, intent)
  if (first.action === 'allow') return { allowed: true, grant: first.grant }
  if (first.action === 'deny') {
    return refuse('policy_denied', `SIRUS will not use ${app.name}: ${first.reason}.`)
  }
  const given = await askForAccess(deps, app, first.request, signal)
  if (given === undefined)
    return refuse('policy_denied', `The user did not allow SIRUS to use ${app.name}.`)
  const second = deps.broker.decide(app, intent)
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

/** Send, delete, submit, pay and settings changes ask every time, whatever was granted. */
export async function confirmIfSensitive(
  deps: ComputerDeps,
  action: ActionDescription,
  ctx: ToolContext,
): Promise<ToolResult<never> | undefined> {
  const verdict = classifyAction(action)
  if (!verdict.sensitive) return undefined
  const request = sensitiveRequest(
    action.app,
    verdict.reason ?? 'This action has consequences',
    ctx.callId,
  )
  const { approvedItemIds } = await askApproval(deps.ask, request, ctx.signal)
  if (approvedItemIds.includes('go')) return undefined
  return toolError(
    'policy_denied',
    `The user did not approve this action: ${verdict.reason ?? 'sensitive action'}.`,
  )
}
