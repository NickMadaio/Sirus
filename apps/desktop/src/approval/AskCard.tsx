import type { AnswerBody } from '@sirus/app-api'
import type { PendingAsk } from '../state/turn-view.js'
import { ApprovalCard } from './ApprovalCard.js'
import { QuestionCard } from './QuestionCard.js'

export function AskCard({
  ask,
  onAnswer,
}: {
  readonly ask: PendingAsk
  readonly onAnswer: (body: AnswerBody) => void
}) {
  return ask.kind === 'approval' ? (
    <ApprovalCard request={ask.request} onAnswer={onAnswer} />
  ) : (
    <QuestionCard question={ask.question} onAnswer={onAnswer} />
  )
}
