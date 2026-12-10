import type { RequestFeatures, RoutedDecision } from '@sirus/router'
import {
  askRoutingDecision,
  type DecisionContext,
  type DecisionRecord,
  type DecisionRoutingDeps,
} from './decision-routing.js'
import type { ModelView } from './routing.js'

export interface DecisionStepInput {
  readonly deps: DecisionRoutingDeps | undefined
  readonly view: ModelView | undefined
  readonly features: RequestFeatures
  readonly computerOn: boolean
  readonly signal: AbortSignal
}

/** Ask the decision model about this turn; `undefined` when there is none or it was unsure. */
export function decisionFor(input: DecisionStepInput): Promise<DecisionRecord | undefined> {
  const { deps, view, features } = input
  if (deps === undefined || view === undefined) return Promise.resolve(undefined)
  const context: DecisionContext = {
    text: features.text,
    gitRepo: features.gitRepo,
    skills: ['chat', 'research', 'code', ...(input.computerOn ? ['computer'] : [])],
    computerOn: input.computerOn,
    explicitSkill: features.explicitSkill,
    roster: view.roster,
    loaded: view.loaded,
  }
  return askRoutingDecision(deps, context, input.signal)
}

/** Whether the decision model alone settled both the skill and the model, so no other call is needed. */
export const settledAlone = (record: DecisionRecord | undefined): boolean =>
  record?.skill !== undefined && (record.role !== undefined || record.stay)

/**
 * The rules' answer, with the decision model's confident parts laid over it. A skill the user
 * named is never asked about, so never replaced. "Stay" keeps the role the rules chose, and `stay` tells the caller to
 * keep the model that would run anyway.
 */
export function settle(asked: RoutedDecision, record: DecisionRecord | undefined): RoutedDecision {
  if (record === undefined) return asked
  const skill = record.skill ?? asked.skill
  const role = record.role ?? asked.role
  return { ...asked, skill, role, source: 'decision', reason: `${record.model} chose it` }
}
