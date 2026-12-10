import { parseContract } from '@sirus/contracts'
import { DEFAULT_POLICY } from './default-policy.js'
import type { RequestFeatures } from './features.js'
import {
  PolicyOverridesSchema,
  type PolicyOverrides,
  type PolicyRule,
  type PolicyTable,
} from './policy-schema.js'
import type { RouteDecision } from './types.js'

/** A table decision, with how sure it is. Low means: no rule fired, or rules disagreed. */
export interface TableDecision extends RouteDecision {
  readonly confidence: 'high' | 'low'
  /** The ids of the rules that matched, best first. */
  readonly matched: readonly string[]
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)

const keywordPattern = (word: string): RegExp =>
  new RegExp(String.raw`(?<![\p{L}\p{N}])${escapeRegExp(word)}(?![\p{L}\p{N}])`, 'iu')

function textMatches(rule: PolicyRule, text: string): boolean | undefined {
  const { keywords, patterns } = rule.when
  if (keywords === undefined && patterns === undefined) return undefined
  const words = (keywords ?? []).some((word) => keywordPattern(word).test(text))
  return words || (patterns ?? []).some((source) => new RegExp(source, 'iu').test(text))
}

/** Whether every condition of the rule holds for these features. */
export function ruleMatches(rule: PolicyRule, features: RequestFeatures): boolean {
  const { when } = rule
  const checks = [
    textMatches(rule, features.text),
    when.attachments?.some((kind) => features.attachments.includes(kind)),
    when.gitRepo === undefined ? undefined : when.gitRepo === features.gitRepo,
    when.appMention === undefined ? undefined : when.appMention === features.appMention,
    when.minLength === undefined ? undefined : features.length >= when.minLength,
    when.maxLength === undefined ? undefined : features.length <= when.maxLength,
  ]
  return checks.every((check) => check !== false)
}

/** Matching rules, best first: higher priority, then earlier in the table. */
function matchingRules(table: PolicyTable, features: RequestFeatures): readonly PolicyRule[] {
  return table.rules
    .map((rule, index) => ({ rule, index }))
    .filter(({ rule }) => ruleMatches(rule, features))
    .sort((a, b) => b.rule.priority - a.rule.priority || a.index - b.index)
    .map(({ rule }) => rule)
}

function explicitDecision(table: PolicyTable, features: RequestFeatures, matched: PolicyRule[]) {
  const skill = features.explicitSkill
  if (skill === undefined) return undefined
  const rule = matched.find((candidate) => candidate.skill === skill)
  const role = rule?.role ?? table.skillRoles[skill] ?? table.fallback.role
  return {
    skill,
    role,
    reason: `you chose the ${skill} skill`,
    confidence: 'high',
    matched: matched.map((entry) => entry.id),
  } satisfies TableDecision
}

/** Choose a skill and a role from the table alone. Pure; never calls a model. */
export function decideByTable(
  features: RequestFeatures,
  table: PolicyTable = DEFAULT_POLICY,
): TableDecision {
  const matched = [...matchingRules(table, features)]
  const explicit = explicitDecision(table, features, matched)
  if (explicit !== undefined) return explicit
  const [best] = matched
  if (best === undefined) return { ...table.fallback, confidence: 'low', matched: [] }
  const rivals = matched.filter(
    (rule) => rule.priority === best.priority && rule.skill !== best.skill,
  )
  return {
    skill: best.skill,
    role: best.role,
    reason: best.reason,
    confidence: rivals.length === 0 ? 'high' : 'low',
    matched: matched.map((rule) => rule.id),
  }
}

/** The shipped table with the user's changes on top: replaced and added rules, dropped ids. */
export function applyOverrides(base: PolicyTable, overrides: PolicyOverrides): PolicyTable {
  const replaced = new Set(overrides.rules.map((rule) => rule.id))
  const dropped = new Set(overrides.disable)
  const kept = base.rules.filter((rule) => !replaced.has(rule.id) && !dropped.has(rule.id))
  return {
    ...base,
    rules: [...overrides.rules, ...kept],
    skillRoles: { ...base.skillRoles, ...overrides.skillRoles },
  }
}

/** Read the user's settings (unknown data) into a table. Throws `validation` with the Zod message. */
export function resolvePolicy(raw: unknown, base: PolicyTable = DEFAULT_POLICY): PolicyTable {
  if (raw === undefined) return base
  return applyOverrides(base, parseContract(PolicyOverridesSchema, raw, 'router policy'))
}
