import { z } from 'zod'

export const NUM_CTX_MIN = 512
export const NUM_CTX_MAX = 1_048_576

/** A context window in tokens: the one range every surface (provider, CLI, HTTP) accepts. */
export const NumCtxSchema = z.number().int().min(NUM_CTX_MIN).max(NUM_CTX_MAX)

/**
 * What to load: the model, the context it is loaded at, and how long to keep it (-1 forever). A
 * keep-alive of 0 is refused here: in the runtime it means "unload now".
 */
export const LoadRequestSchema = z.object({
  model: z.string().min(1).max(256),
  numCtx: NumCtxSchema,
  keepAliveSeconds: z
    .number()
    .int()
    .refine((seconds) => seconds === -1 || seconds > 0, 'a positive keep-alive, or -1 for forever'),
})

export type LoadRequest = Readonly<z.infer<typeof LoadRequestSchema>>
