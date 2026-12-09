export interface LabelledScreen {
  readonly id: string
  /** What a person says the score should be, 0 to 3. */
  readonly expected: number
}

export interface Disagreement {
  readonly id: string
  readonly expected: number
  readonly actual: number
}

export interface AgreementReport {
  readonly total: number
  /** Share where both sides agree on keep (score 1 to 3) versus drop (score 0). */
  readonly keepDropAgreement: number
  /** Share with the exact same score. */
  readonly exactAgreement: number
  readonly disagreements: readonly Disagreement[]
}

/**
 * Compare a model's scores with human labels. The acceptance test uses `keepDropAgreement`
 * (at least 0.85). A screen with no score counts as 0.
 */
export function evaluateAgreement(
  labels: readonly LabelledScreen[],
  scores: Readonly<Record<string, number>>,
): AgreementReport {
  const rows = labels.map((label) => ({ ...label, actual: scores[label.id] ?? 0 }))
  const keepSame = rows.filter((row) => row.expected > 0 === row.actual > 0)
  const exact = rows.filter((row) => row.expected === row.actual)
  const total = rows.length
  return {
    total,
    keepDropAgreement: total === 0 ? 0 : keepSame.length / total,
    exactAgreement: total === 0 ? 0 : exact.length / total,
    disagreements: rows
      .filter((row) => row.expected > 0 !== row.actual > 0)
      .map(({ id, expected, actual }) => ({ id, expected, actual })),
  }
}
