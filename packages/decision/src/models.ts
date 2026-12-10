const GIB = 1024 ** 3

export interface DecisionModelInfo {
  readonly name: string
  /** About how big the download is, in MB (a rounded figure for the screen). */
  readonly approxMb: number
}

/**
 * The decision models SIRUS offers, from Ollama's library. The tags live here and nowhere else;
 * the user can pick another in settings (`decisionModel`).
 */
export const DECISION_MODEL_SMALL: DecisionModelInfo = { name: 'tev1:0.8b', approxMb: 830 }
export const DECISION_MODEL_LARGE: DecisionModelInfo = { name: 'tev1:4b', approxMb: 4400 }

/** A machine with at least this much memory gets the larger one (24 GiB). */
export const LARGE_DECISION_MIN_BYTES = 24 * GIB

/** Every tag of a decision model family: these answer questions and are never chat candidates. */
export const DECISION_FAMILIES = ['tev1', 'nimble', 'clef'] as const

/** Whether a model name belongs to a decision family (`tev1`, `tev1:4b`, `clef:cloud`, ...). */
export function isDecisionModel(name: string, configured?: string): boolean {
  if (configured !== undefined && name === configured) return true
  const family = name.split(':')[0]?.split('/').pop() ?? ''
  return DECISION_FAMILIES.some((known) => known === family)
}

/** The decision model for this machine; one the user chose wins (size unknown). */
export function decisionModelFor(totalMemBytes: number, override?: string): DecisionModelInfo {
  const chosen = override?.trim()
  if (chosen !== undefined && chosen !== '') return { name: chosen, approxMb: 0 }
  return totalMemBytes >= LARGE_DECISION_MIN_BYTES ? DECISION_MODEL_LARGE : DECISION_MODEL_SMALL
}
