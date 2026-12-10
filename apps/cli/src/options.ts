import { SetupStepSchema } from '@sirus/app-api'
import { NumCtxSchema as SharedNumCtxSchema } from '@sirus/contracts'
import { z } from 'zod'

/** `--num-ctx`: a whole number of tokens, 512 to 1048576. */
export const NumCtxSchema = z.coerce.number().pipe(SharedNumCtxSchema)

/** `--mode`: the user-facing names; `chat` means no tools at all. */
export const ModeSchema = z
  .enum(['native', 'json', 'text', 'chat'])
  .transform((mode) => (mode === 'chat' ? ('chatOnly' as const) : mode))

export const ProbeOptionsSchema = z.object({
  numCtx: NumCtxSchema.optional(),
  yes: z.boolean().default(false),
})

export const ChatOptionsSchema = z.object({
  skill: z.enum(['auto', 'chat', 'code', 'research', 'computer']).default('auto'),
  workspace: z.string().min(1).optional(),
  demoTools: z.boolean().default(false),
  model: z.string().min(1).optional(),
  numCtx: NumCtxSchema.optional(),
  mode: ModeSchema.optional(),
  yes: z.boolean().default(false),
  orchestrator: z.boolean().default(false),
  computer: z.boolean().default(false),
  screen: z.boolean().default(false),
})

export const TraceListOptionsSchema = z.object({
  limit: z.coerce.number().int().positive().default(20),
})

export const TurnIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_.-]+$/, 'letters, digits, _ . - only')

export const SetupOptionsSchema = z.object({
  yes: z.boolean().default(false),
  step: SetupStepSchema.optional(),
})
