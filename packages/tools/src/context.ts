import { isAbsolute, relative, resolve } from 'node:path'
import type { PolicyDecision, ToolContext } from '@sirus/contracts'

/**
 * What the loop may add to the `ToolContext` for the coding tools. The shared contract has no
 * slot for either field yet, so they are read defensively and ignored when absent.
 */
export interface CodingToolContext extends ToolContext {
  /**
   * Paths the user approved when a partial verdict applied to a multi-item card. `delete_paths`
   * deletes only these. When absent, the loop must filter the call's `paths` itself.
   */
  readonly approvedItems?: readonly string[]
  /** The policy gate's decision for this call; `run_shell` can require it. */
  readonly policyDecision?: PolicyDecision
}

export function approvedItemsOf(ctx: ToolContext): readonly string[] | undefined {
  const value = (ctx as Partial<CodingToolContext>).approvedItems
  return Array.isArray(value) ? (value as readonly string[]) : undefined
}

export function policyDecisionOf(ctx: ToolContext): PolicyDecision | undefined {
  return (ctx as Partial<CodingToolContext>).policyDecision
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
