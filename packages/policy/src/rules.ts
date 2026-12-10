import { PermissionTierSchema, SirusError, type PermissionTier } from '@sirus/contracts'
import { z } from 'zod'
import { compileGlob } from './glob.js'
import { expandText, type Env } from './expand.js'
import { maxTier } from './risk.js'

const MatchSchema = z
  .strictObject({
    /** Glob on the tool name. */
    tool: z.string().min(1).optional(),
    /** Glob on one shell command (`git commit`, `npm test *`). A plain command also matches its arguments. */
    command: z.string().min(1).optional(),
    /** Glob on a resolved absolute path (`/Users/me/project/**`). `~` means the home folder. */
    pathGlob: z.string().min(1).optional(),
  })
  .refine(
    (match) =>
      match.tool !== undefined || match.command !== undefined || match.pathGlob !== undefined,
    {
      error: 'a rule must match on at least one of tool, command or pathGlob',
    },
  )

export const RuleSchema = z.strictObject({
  match: MatchSchema,
  tier: PermissionTierSchema,
  /** Shown when the rule decides something. */
  note: z.string().min(1).optional(),
})

export type Rule = z.infer<typeof RuleSchema>

export const RuleLayersSchema = z.strictObject({
  user: z.array(RuleSchema).default([]),
  project: z.array(RuleSchema).default([]),
  session: z.array(RuleSchema).default([]),
})

export type RuleLayers = z.infer<typeof RuleLayersSchema>
export type RuleLayer = keyof RuleLayers

export const NO_RULES: RuleLayers = Object.freeze({ user: [], project: [], session: [] })

/** Validate rules from a file or a settings UI. Throws a `validation` error naming the problem. */
export function parseRuleLayers(input: unknown): RuleLayers {
  const result = RuleLayersSchema.safeParse(input)
  if (!result.success)
    throw new SirusError('validation', `Invalid policy rules: ${z.prettifyError(result.error)}`)
  return result.data
}

/** What a rule is matched against: one tool call, or one command inside a shell call. */
export interface RuleSubject {
  readonly tool: string
  readonly command?: string
  /** Absolute paths the call touches. */
  readonly paths: readonly string[]
}

function matchesCommand(pattern: string, command: string): boolean {
  return compileGlob(pattern).test(command) || compileGlob(`${pattern} *`).test(command)
}

export function ruleMatches(rule: Rule, subject: RuleSubject, env: Env): boolean {
  const { tool, command, pathGlob } = rule.match
  if (tool !== undefined && !compileGlob(tool).test(subject.tool)) return false
  if (
    command !== undefined &&
    (subject.command === undefined || !matchesCommand(command, subject.command))
  ) {
    return false
  }
  if (pathGlob !== undefined) {
    const pattern = expandText(pathGlob, env).text
    const regex = compileGlob(pattern, { pathMode: true })
    if (subject.paths.length === 0) return false
    // An allow must cover every path; a deny or confirm triggers on any one of them.
    const covered =
      rule.tier === 'auto'
        ? subject.paths.every((path) => regex.test(path))
        : subject.paths.some((path) => regex.test(path))
    if (!covered) return false
  }
  return true
}

export interface RuleBase {
  readonly tier: PermissionTier
  /** False when no rule may lift this to `auto`. */
  readonly liftable: boolean
}

export interface RuleOutcome {
  readonly tier: PermissionTier
  /** The rule note or a standard line, when a rule changed or confirmed the tier. */
  readonly reasons: readonly string[]
  /** True when a confirm rule asked: the user wrote that ask, so no permission mode lifts it. */
  readonly askedByRule?: boolean
}

export interface RuleOptions {
  readonly env: Env
  /** Let `auto` rules from the project's own files lift a `confirm`. Off by default: a repo is not the user. */
  readonly trustProjectAllows?: boolean
}

const LAYER_ORDER: readonly RuleLayer[] = ['user', 'project', 'session']

/**
 * Apply layered rules to a built-in decision. The most restrictive tier wins, except that a
 * user or session `auto` rule can lift `confirm` to `auto`. Nothing lifts a `deny`: the built-in
 * blacklist is a floor, and "always allow" never reaches it.
 */
export function applyRules(
  base: RuleBase,
  subject: RuleSubject,
  layers: RuleLayers,
  options: RuleOptions,
): RuleOutcome {
  const matched = LAYER_ORDER.flatMap((layer) =>
    layers[layer]
      .filter((rule) => ruleMatches(rule, subject, options.env))
      .map((rule) => ({ layer, rule })),
  )
  if (base.tier === 'deny') return { tier: 'deny', reasons: [] }
  const denied = matched.find(({ rule }) => rule.tier === 'deny')
  if (denied) return { tier: 'deny', reasons: [denied.rule.note ?? 'Blocked by a deny rule'] }
  const asked = matched.filter(({ rule }) => rule.tier === 'confirm')
  const floor = asked.length > 0 ? maxTier(base.tier, 'confirm') : base.tier
  if (asked.length > 0)
    return {
      tier: floor,
      reasons: [asked[0]?.rule.note ?? 'A rule asks first'],
      askedByRule: true,
    }
  const lifting = matched.find(
    ({ layer, rule }) =>
      rule.tier === 'auto' && (layer !== 'project' || options.trustProjectAllows === true),
  )
  if (lifting && base.tier === 'confirm' && base.liftable) {
    return { tier: 'auto', reasons: [lifting.rule.note ?? `Allowed by your ${lifting.layer} rule`] }
  }
  return { tier: base.tier, reasons: [] }
}
