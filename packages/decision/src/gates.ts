import type { DecisionAnswer } from './schemas.js'

/**
 * When a decision is trusted. The model's own `confidence` is an entropy figure that rewards a
 * peaked distribution, not a right one, so it is never used. A choice is settled when the top
 * option's (averaged) probability is high enough and clearly ahead of the runner-up. Both
 * numbers are per question, here and nowhere else (the Test button shares them).
 */
export interface ChoiceGate {
  /** The least probability the top option may have. */
  readonly minProbability: number
  /** The least lead the top option must have over the second. */
  readonly minMargin: number
}

export const QUESTION_GATES = {
  skill: { minProbability: 0.5, minMargin: 0.15 },
  model: { minProbability: 0.5, minMargin: 0.15 },
} as const satisfies Record<string, ChoiceGate>

/** The yes/no "must the user be asked first" question: asked about when P(yes) reaches this. */
export const CLARIFY_MIN_YES = 0.65

export interface Ranked {
  readonly choice: string
  readonly probability: number
  /** The lead over the second option (the whole probability when there is only one). */
  readonly margin: number
}

/** The top option of a choice answer, with its probability and its lead over the second. */
export function rankChoice(answer: DecisionAnswer | undefined): Ranked | undefined {
  if (answer?.type !== 'choice') return undefined
  const sorted = Object.entries(answer.probabilities).sort((a, b) => b[1] - a[1])
  const top = sorted[0]
  if (top === undefined) return undefined
  // The answer's own pick breaks a tie, as the backend does.
  const choice = answer.probabilities[answer.choice] === top[1] ? answer.choice : top[0]
  return { choice, probability: top[1], margin: top[1] - (sorted[1]?.[1] ?? 0) }
}

/** The top option when it passes the gate, else undefined (the rules decide that part). */
export function settledChoice(
  answer: DecisionAnswer | undefined,
  gate: ChoiceGate,
): Ranked | undefined {
  const ranked = rankChoice(answer)
  if (ranked === undefined) return undefined
  return ranked.probability >= gate.minProbability && ranked.margin >= gate.minMargin
    ? ranked
    : undefined
}

/** Whether a yes/no answer says yes firmly enough to ask the user first. */
export function clarifies(answer: DecisionAnswer | undefined): boolean {
  return answer?.type === 'noul' && answer.noul >= CLARIFY_MIN_YES
}
