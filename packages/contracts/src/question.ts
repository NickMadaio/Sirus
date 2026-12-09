import { z } from 'zod'
import { SirusError } from './errors.js'
import { IdSchema, hasUniqueValues, type Contract } from './primitives.js'

export const QuestionChoiceSchema = z.strictObject({
  id: IdSchema,
  label: z.string().min(1),
  detail: z.string().optional(),
})

/**
 * A question about the goal (not a permission: that is an ApprovalRequest).
 * Surfaces always add "just pick for me".
 */
export const QuestionSchema = z
  .strictObject({
    id: IdSchema,
    prompt: z.string().min(1),
    choices: z.array(QuestionChoiceSchema).min(1).optional(),
    /** Whether a typed answer is accepted. */
    freeText: z.boolean().optional(),
    /** What the harness assumes if nobody answers or the user says "pick for me". */
    defaultChoiceId: IdSchema.optional(),
  })
  .refine((q) => q.choices !== undefined || q.freeText === true, {
    error: 'a question needs choices or free text',
  })
  .refine((q) => hasUniqueValues((q.choices ?? []).map((choice) => choice.id)), {
    error: 'choice ids must be unique',
    path: ['choices'],
  })
  .refine(
    (q) =>
      q.defaultChoiceId === undefined ||
      (q.choices ?? []).some((choice) => choice.id === q.defaultChoiceId),
    { error: 'the default must be one of the choices', path: ['defaultChoiceId'] },
  )

export type Question = Contract<typeof QuestionSchema>
export type QuestionChoice = Contract<typeof QuestionChoiceSchema>

/**
 * The answer to a Question. `assumed` means the harness carried on with a
 * stated assumption (ask budget spent, or no reply) rather than the user answering.
 */
export const AnswerSchema = z
  .strictObject({
    questionId: IdSchema,
    choiceId: IdSchema.optional(),
    text: z.string().min(1).optional(),
    /** The user chose "just pick for me". */
    pickedForMe: z.boolean().optional(),
    source: z.enum(['user', 'assumed']),
  })
  .refine(
    (a) =>
      a.source === 'assumed' ||
      a.choiceId !== undefined ||
      a.text !== undefined ||
      a.pickedForMe === true,
    { error: 'a user answer needs a choice, text or "pick for me"' },
  )

export type Answer = Contract<typeof AnswerSchema>

/** Check that `answer` fits `question`; throws `validation` otherwise. */
export function validateAnswer(question: Question, answer: Answer): Answer {
  const fail = (why: string): never => {
    throw new SirusError('validation', `Answer does not fit question ${question.id}: ${why}`)
  }
  if (answer.questionId !== question.id) fail(`it answers ${answer.questionId}`)
  const choiceIds = (question.choices ?? []).map((choice) => choice.id)
  if (answer.choiceId !== undefined && !choiceIds.includes(answer.choiceId)) {
    fail(`unknown choice ${answer.choiceId}`)
  }
  if (answer.text !== undefined && question.freeText !== true) fail('free text is not allowed')
  return answer
}
