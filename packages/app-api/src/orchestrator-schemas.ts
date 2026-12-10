import { z } from 'zod'

/**
 * The orchestrator's decision model, as the Models page and Setup show it. `enabled` is the
 * effective value: the user's switch, or on when nothing was chosen and the model is installed.
 */
/** A decision model the user can pick in Settings; the first is the default on every machine. */
export const DecisionChoiceSchema = z.object({
  name: z.string().min(1),
  approxMb: z.number().nonnegative(),
})

export const OrchestratorInfoSchema = z.object({
  enabled: z.boolean(),
  /** False on a runtime that cannot answer decision calls (only Ollama does today). */
  supported: z.boolean(),
  model: z.string().min(1),
  /** About how many MB the download is; 0 when unknown (a model the user chose). */
  approxMb: z.number().nonnegative(),
  installed: z.boolean(),
  /** The models SIRUS offers, default first. Every one runs on this Mac. */
  choices: z.array(DecisionChoiceSchema).optional(),
  /** The runtime is older than 0.35, so it cannot answer decision calls. */
  needsNewerOllama: z.boolean().optional(),
  /** In plain words, why it is installed and on but not working (no room in memory, say). */
  note: z.string().optional(),
})
export type OrchestratorInfo = z.infer<typeof OrchestratorInfoSchema>

const Pick = z.object({ choice: z.string(), confidence: z.number().min(0).max(1) })

/** One sample decision, so the user can see the model work. */
export const OrchestratorTestSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    model: z.string(),
    sample: z.string(),
    skill: Pick,
    role: Pick,
    /** Whether the sample would be asked about before starting. */
    clarify: z.boolean(),
    ms: z.number().int().nonnegative(),
  }),
  z.object({ ok: z.literal(false), error: z.string() }),
])
export type OrchestratorTest = z.infer<typeof OrchestratorTestSchema>
