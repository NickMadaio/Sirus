import { LocalModelNameSchema } from '@sirus/contracts'

export interface DecisionModelInfo {
  readonly name: string
  /** About how big the download is, in MB (a rounded figure for the screen). */
  readonly approxMb: number
}

/**
 * The decision models SIRUS offers, from Ollama's library. The tags live here and nowhere else.
 * The small one is the default on every machine; the 4b is only an opt-in choice in settings.
 */
export const DECISION_MODEL_SMALL: DecisionModelInfo = { name: 'tev1:0.8b', approxMb: 830 }
export const DECISION_MODEL_LARGE: DecisionModelInfo = { name: 'tev1:4b', approxMb: 4400 }

/** Every tag of a decision model family: these answer questions and are never chat candidates. */
export const DECISION_FAMILIES = ['tev1', 'nimble', 'clef'] as const

/**
 * A decision model's name: the strict `name[:tag]` a pull takes, and never a cloud model. The
 * decision model reads every request, so it must run on this machine.
 */
export const DecisionModelNameSchema = LocalModelNameSchema

/** Whether a model name belongs to a decision family (`tev1`, `tev1:4b`, `clef:cloud`, ...). */
export function isDecisionModel(name: string, configured?: string): boolean {
  if (configured !== undefined && name === configured) return true
  const family = name.split(':')[0]?.split('/').pop() ?? ''
  return DECISION_FAMILIES.some((known) => known === family)
}

/**
 * The decision model: the small one unless the user chose another. A choice that is not a valid
 * local model name (a cloud model, a URL) is ignored.
 */
export function decisionModelFor(override?: string): DecisionModelInfo {
  const chosen = DecisionModelNameSchema.safeParse(override?.trim())
  if (!chosen.success) return DECISION_MODEL_SMALL
  return (
    [DECISION_MODEL_SMALL, DECISION_MODEL_LARGE].find((m) => m.name === chosen.data) ?? {
      name: chosen.data,
      approxMb: 0,
    }
  )
}
