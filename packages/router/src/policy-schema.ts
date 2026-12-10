import { z } from 'zod'
import { ATTACHMENT_KINDS } from './features.js'
import { ModelRoleSchema, RouterSkillSchema } from './types.js'

const MAX_PATTERN_CHARS = 400

const PatternSchema = z
  .string()
  .min(1)
  .max(MAX_PATTERN_CHARS)
  .refine(
    (source) => {
      try {
        new RegExp(source, 'iu')
        return true
      } catch {
        return false
      }
    },
    { error: 'not a valid regular expression' },
  )

/** The request features a rule looks at. Every condition that is present must hold. */
export const RuleWhenSchema = z
  .strictObject({
    /** Whole words or phrases, matched without regard to case. Any one matches. */
    keywords: z.array(z.string().min(1).max(80)).min(1).optional(),
    /** Regular expressions (case-insensitive). Any one matches; keywords and patterns are alternatives. */
    patterns: z.array(PatternSchema).min(1).optional(),
    /** Any of these kinds of file is attached. */
    attachments: z.array(z.enum(ATTACHMENT_KINDS)).min(1).optional(),
    gitRepo: z.boolean().optional(),
    /** The request asks to operate an app installed on this machine. */
    appMention: z.boolean().optional(),
    minLength: z.number().int().nonnegative().optional(),
    maxLength: z.number().int().positive().optional(),
  })
  .refine((when) => Object.values(when).some((value) => value !== undefined), {
    error: 'a rule needs at least one condition',
  })

export const PolicyRuleSchema = z.strictObject({
  id: z.string().min(1).max(64),
  when: RuleWhenSchema,
  skill: RouterSkillSchema,
  role: ModelRoleSchema,
  reason: z.string().min(1),
  /** The higher number wins; equal priorities with different skills are a conflict. */
  priority: z.number().int().min(0).max(100).default(10),
})

export type PolicyRule = z.output<typeof PolicyRuleSchema>
export type PolicyRuleInput = z.input<typeof PolicyRuleSchema>

/** The role a skill gets when the user named the skill and no rule says otherwise. */
export const SkillRolesSchema = z.partialRecord(RouterSkillSchema, ModelRoleSchema)

/** The whole table: what ships, or what the user's settings add to it. */
export const PolicyTableSchema = z.strictObject({
  rules: z.array(PolicyRuleSchema),
  skillRoles: SkillRolesSchema.default({}),
  /** Used when no rule matches. */
  fallback: z.strictObject({
    skill: RouterSkillSchema,
    role: ModelRoleSchema,
    reason: z.string().min(1),
  }),
})

export type PolicyTable = z.output<typeof PolicyTableSchema>

/** What a user may set: rules to add or replace (by id), rule ids to drop, role per skill. */
export const PolicyOverridesSchema = z.strictObject({
  rules: z.array(PolicyRuleSchema).default([]),
  disable: z.array(z.string().min(1)).default([]),
  skillRoles: SkillRolesSchema.default({}),
})

export type PolicyOverrides = z.output<typeof PolicyOverridesSchema>
