import type { RequestFeatures, RoutedDecision } from '@sirus/router'
import {
  askRoutingDecision,
  type DecisionContext,
  type DecisionOutcome,
  type DecisionRecord,
  type DecisionRoutingDeps,
  type Locks,
} from './decision-routing.js'
import type { ModelView } from './routing.js'

export interface DecisionStepInput {
  readonly deps: DecisionRoutingDeps | undefined
  readonly view: ModelView | undefined
  readonly features: RequestFeatures
  readonly computerOn: boolean
  /** The user picked a model in the composer. */
  readonly userModel: boolean
  readonly signal: AbortSignal
}

/**
 * What a hard fact of the request has already fixed. These win over the decision model: it is
 * not asked about them, and its answer is never laid over them.
 * - an attached image needs a vision model (and the chat skill the table gives it);
 * - an app the user named is the computer skill's job, when that skill can run;
 * - the user's own model pick in the composer is the model, whatever the role.
 */
export function locksFor(
  features: RequestFeatures,
  input: { readonly computerOn: boolean; readonly userModel: boolean },
): Locks {
  const image = features.attachments.includes('image')
  const app = features.appMention && input.computerOn
  return { skill: image || app, role: image || input.userModel }
}

/**
 * The hard fact "an app was named" holds whatever else matched: a rule that only reads the screen
 * must not turn a request to act in an app into chat. An attached image, or a skill the user
 * named, still wins.
 */
export function holdApp(
  decision: RoutedDecision,
  features: RequestFeatures,
  computerOn: boolean,
): RoutedDecision {
  const held =
    features.appMention &&
    computerOn &&
    features.explicitSkill === undefined &&
    !features.attachments.includes('image')
  if (!held || decision.skill === 'computer') return decision
  const reason = 'the request is about doing something in an app on this Mac'
  return { ...decision, skill: 'computer', role: 'standard', reason, source: 'table' }
}

/** Ask the decision model about this turn; no record when there is none or it was unsure. */
export function decisionFor(input: DecisionStepInput): Promise<DecisionOutcome> {
  const { deps, view, features } = input
  if (deps === undefined || view === undefined) {
    return Promise.resolve({ record: undefined, reason: undefined })
  }
  const context: DecisionContext = {
    text: features.text,
    gitRepo: features.gitRepo,
    skills: ['chat', 'research', 'code', ...(input.computerOn ? ['computer'] : [])],
    computerOn: input.computerOn,
    explicitSkill: features.explicitSkill,
    locked: locksFor(features, input),
    roster: view.roster,
    loaded: view.loaded,
  }
  return askRoutingDecision(deps, context, input.signal)
}

/** Whether the decision model alone settled both the skill and the model, so no other call is needed. */
export const settledAlone = (record: DecisionRecord | undefined): boolean =>
  record?.skill !== undefined && (record.role !== undefined || record.stay)

/**
 * The rules' answer, with the decision model's sure parts laid over it, except where a hard fact
 * (`locks`) fixed the part. A skill the user named is never asked about, so never replaced.
 * "Stay" keeps the role the rules chose, and `stay` tells the caller to keep the model that
 * would run anyway.
 */
export function settle(
  asked: RoutedDecision,
  record: DecisionRecord | undefined,
  locks: Locks = { skill: false, role: false },
): RoutedDecision {
  if (record === undefined) return asked
  const skill = locks.skill ? asked.skill : (record.skill ?? asked.skill)
  const role = locks.role ? asked.role : (record.role ?? asked.role)
  if (locks.skill && locks.role) return asked
  return { ...asked, skill, role, source: 'decision', reason: `${record.model} chose it` }
}
