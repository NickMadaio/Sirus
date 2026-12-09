import { isAbsolute, relative, resolve } from 'node:path'
import type { PolicyDecision, ToolContext } from '@sirus/contracts'

/** The items the user approved on this call's card, if the call was split into items. */
export function approvedItemsOf(ctx: ToolContext): readonly string[] | undefined {
  return ctx.approvedItems
}

/** The gate's decision for this call as a `PolicyDecision`, if a gate was in use. */
export function policyDecisionOf(ctx: ToolContext): PolicyDecision | undefined {
  if (ctx.policy === undefined) return undefined
  return { action: ctx.policy.decision, reason: ctx.policy.reasons.join('; ') || 'policy decision' }
}

/** Resolve a model-supplied path against the working folder. */
export function resolveInCwd(ctx: ToolContext, path: string): string {
  return resolve(ctx.cwd, path)
}

/** Show a path relative to the first workspace root that contains it, else as given. */
export function displayPath(roots: readonly string[], absolute: string): string {
  for (const root of roots) {
    const rel = relative(root, absolute)
    if (rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)) return rel
  }
  return absolute
}

export function errnoCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : undefined
}
