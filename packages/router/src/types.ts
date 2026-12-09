import { z } from 'zod'

/** The skills a request can be routed to. They match the runtime's concrete skills. */
export const ROUTER_SKILLS = ['chat', 'code', 'research', 'computer'] as const
export const RouterSkillSchema = z.enum(ROUTER_SKILLS)
export type RouterSkill = z.infer<typeof RouterSkillSchema>

/**
 * What a request needs from a model. `small`, `standard` and `large` are size tiers; `coder` and
 * `vision` are specialities that fall back to a tier when no such model is installed.
 */
export const MODEL_ROLES = ['small', 'standard', 'large', 'coder', 'vision'] as const
export const ModelRoleSchema = z.enum(MODEL_ROLES)
export type ModelRole = z.infer<typeof ModelRoleSchema>

/** Which installed model the user assigned to each role, if any. Names come from the user only. */
export const RoleAssignmentsSchema = z.partialRecord(ModelRoleSchema, z.string().min(1))
export type RoleAssignments = z.infer<typeof RoleAssignmentsSchema>

/** What a routing step decided. */
export interface RouteDecision {
  readonly skill: RouterSkill
  readonly role: ModelRole
  /** Plain words for the trace and the progress note. */
  readonly reason: string
}
