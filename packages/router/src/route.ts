import { DEFAULT_POLICY } from './default-policy.js'
import type { RequestFeatures } from './features.js'
import type { PolicyTable } from './policy-schema.js'
import { decideByTable, type TableDecision } from './policy.js'
import { askRouterModel, type RouterModel } from './router-model.js'
import type { RouteDecision } from './types.js'

export interface RouteInput {
  readonly features: RequestFeatures
  readonly table?: PolicyTable
  /** A small model that is already loaded. Absent: the table decides alone, and nothing loads. */
  readonly router?: RouterModel | undefined
  readonly signal?: AbortSignal
}

export type RouteSource = 'table' | 'router' | 'decision'

export interface RoutedDecision extends RouteDecision {
  readonly source: RouteSource
  readonly table: TableDecision
}

/**
 * Skill and role for one request. The table decides; only when it is unsure (no rule, or rules
 * that disagree) and a loaded small model was given does one model call settle it. Any failure
 * of that call keeps the table's answer.
 */
export async function route(input: RouteInput): Promise<RoutedDecision> {
  const table = decideByTable(input.features, input.table ?? DEFAULT_POLICY)
  const asModel = table.confidence === 'low' && input.router !== undefined
  if (!asModel)
    return { skill: table.skill, role: table.role, reason: table.reason, source: 'table', table }
  const answer = await askRouterModel(input.router, input.features, table, input.signal)
  if (answer === undefined) {
    return { skill: table.skill, role: table.role, reason: table.reason, source: 'table', table }
  }
  const { skill, role, reason } = answer
  return { skill, role, reason, source: 'router', table }
}
