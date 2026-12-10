import type { AnswerBody } from '@sirus/app-api'
import type { PendingAsk } from '../state/turn-view.js'
import { ApprovalCard, type ModeHint } from './ApprovalCard.js'
import { QuestionCard } from './QuestionCard.js'

export function AskCard({
  ask,
  onAnswer,
  modeHint,
}: {
  readonly ask: PendingAsk
  readonly onAnswer: (body: AnswerBody) => void
  readonly modeHint?: ModeHint | undefined
}) {
  return ask.kind === 'approval' ? (
    <ApprovalCard request={ask.request} onAnswer={onAnswer} modeHint={modeHint} />
  ) : (
    <QuestionCard question={ask.question} onAnswer={onAnswer} />
  )
}
