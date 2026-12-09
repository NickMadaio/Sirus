import type { AnswerBody } from '@sirus/app-api'

type ApprovalBody = Extract<AnswerBody, { kind: 'approval' }>
type QuestionBody = Extract<AnswerBody, { kind: 'question' }>

export const approveAll = (askId: string): ApprovalBody => ({
  askId,
  kind: 'approval',
  decision: 'approve_all',
})

export const denyAll = (askId: string): ApprovalBody => ({
  askId,
  kind: 'approval',
  decision: 'deny_all',
})

/** Approve only the chosen items. None chosen is a denial; all chosen is an approval. */
export function approveSome(
  askId: string,
  allItemIds: readonly string[],
  chosen: readonly string[],
): ApprovalBody {
  const itemIds = allItemIds.filter((id) => chosen.includes(id))
  if (itemIds.length === 0) return denyAll(askId)
  if (itemIds.length === allItemIds.length) return approveAll(askId)
  return { askId, kind: 'approval', decision: 'partial', itemIds }
}

/** A typed reply such as "no, only these two". The core parses it; blank text sends nothing. */
export function approvalText(askId: string, text: string): ApprovalBody | null {
  const trimmed = text.trim()
  return trimmed === '' ? null : { askId, kind: 'approval', text: trimmed }
}

export const questionChoice = (askId: string, choice: string): QuestionBody => ({
  askId,
  kind: 'question',
  choice,
})

export function questionText(askId: string, text: string): QuestionBody | null {
  const trimmed = text.trim()
  return trimmed === '' ? null : { askId, kind: 'question', text: trimmed }
}

/** "Just pick for me": take the default choice when there is one. */
export function questionPickForMe(
  askId: string,
  defaultChoiceId: string | undefined,
): QuestionBody {
  return defaultChoiceId === undefined
    ? { askId, kind: 'question', text: 'Just pick for me' }
    : questionChoice(askId, defaultChoiceId)
}
