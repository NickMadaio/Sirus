import { z } from 'zod'
import { RiskSchema } from './approval.js'
import { IdSchema, hasUniqueValues, type Contract } from './primitives.js'

export const STEP_STATUSES = ['pending', 'running', 'done', 'failed', 'skipped'] as const

export const StepStatusSchema = z.enum(STEP_STATUSES)

export type StepStatus = z.infer<typeof StepStatusSchema>

export const PlanStepSchema = z.strictObject({
  id: IdSchema,
  /** Written once by the model, up front. */
  title: z.string().min(1),
  status: StepStatusSchema,
  /** A stated assumption or short status line for this step. */
  note: z.string().optional(),
})

export type PlanStep = Contract<typeof PlanStepSchema>

/**
 * A checklist, always sent whole (never as a patch: easier for small models
 * and for surfaces). Planning itself only gets read-only tools.
 */
export const PlanSchema = z
  .strictObject({
    steps: z.array(PlanStepSchema).min(1),
    risk: RiskSchema,
    /** Large or destructive plans wait for the user's OK before starting. */
    waitsForApproval: z.boolean(),
    /** Medium-risk plans start after this window unless the user redirects them. */
    startsAfterMs: z.number().int().nonnegative().optional(),
  })
  .refine((plan) => hasUniqueValues(plan.steps.map((step) => step.id)), {
    error: 'step ids must be unique',
    path: ['steps'],
  })

export type Plan = Contract<typeof PlanSchema>
