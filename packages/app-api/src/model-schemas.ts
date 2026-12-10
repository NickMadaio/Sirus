import { NumCtxSchema, PullModelNameSchema, SystemMemorySchema } from '@sirus/contracts'
import { z } from 'zod'

export { SystemMemorySchema }
export type { MemoryModel, SystemMemory } from '@sirus/contracts'

const Bytes = z.number().int().nonnegative()

/** Load one installed model now. `numCtx` is optional; SIRUS picks a sensible one. */
export const LoadModelBodySchema = z.object({
  model: z.string().min(1).max(256),
  numCtx: NumCtxSchema.optional(),
})
export type LoadModelBody = z.infer<typeof LoadModelBodySchema>

export const LoadModelResultSchema = z.object({
  model: z.string(),
  numCtx: z.number().int().positive(),
  /** `already_loaded` means nothing was done: it was in memory already. */
  status: z.enum(['loaded', 'already_loaded']),
})
export type LoadModelResult = z.infer<typeof LoadModelResultSchema>

/** Download a model by name (`name` or `name:tag`; never a URL or a path). */
export const PullModelBodySchema = z.object({ model: PullModelNameSchema })
export type PullModelBody = z.infer<typeof PullModelBodySchema>

export const PULL_STATUSES = ['idle', 'pulling', 'done', 'error'] as const
export const PullStatusSchema = z.enum(PULL_STATUSES)
export type PullStatus = z.infer<typeof PullStatusSchema>

/** Where the one model download stands. `idle` means nothing has been asked for. */
export const PullInfoSchema = z.object({
  status: PullStatusSchema,
  model: z.string().optional(),
  /** Something to tell the user that is not an error (for example, the disk was not checked). */
  note: z.string().optional(),
  /** What the runtime said last ("pulling manifest", "verifying"). */
  step: z.string().optional(),
  completedBytes: Bytes.optional(),
  totalBytes: Bytes.optional(),
  /** Plain words for the app to show when `status` is `error`. */
  error: z.string().optional(),
})
export type PullInfo = z.infer<typeof PullInfoSchema>
