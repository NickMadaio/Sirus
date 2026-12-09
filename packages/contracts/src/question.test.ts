import { describe, expect, it } from 'vitest'
import { isSirusError } from './errors.js'
import {
  AnswerSchema,
  QuestionSchema,
  validateAnswer,
  type Answer,
  type Question,
} from './question.js'

const question: Question = {
  id: 'q_1',
  prompt: 'Which report should I update?',
  choices: [
    { id: 'c1', label: 'Q3 sales' },
    { id: 'c2', label: 'Q4 forecast', detail: 'draft' },
  ],
  freeText: true,
  defaultChoiceId: 'c1',
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run()
  } catch (error) {
    return isSirusError(error) ? error.code : 'not-sirus'
  }
  return undefined
}

describe('QuestionSchema', () => {
  it('accepts choices with free text and a default', () => {
    expect(QuestionSchema.parse(question)).toEqual(question)
  })

  it('accepts a free-text-only question', () => {
    const open = { id: 'q_2', prompt: 'What should the title be?', freeText: true }
    expect(QuestionSchema.parse(open)).toEqual(open)
  })

  it.each([
    ['neither choices nor free text', { choices: undefined, freeText: false }],
    ['a default that is not a choice', { defaultChoiceId: 'c9' }],
    [
      'duplicate choice ids',
      {
        choices: [
          { id: 'c1', label: 'a' },
          { id: 'c1', label: 'b' },
        ],
      },
    ],
    ['empty prompt', { prompt: '' }],
  ])('rejects %s', (_label, patch) => {
    expect(QuestionSchema.safeParse({ ...question, ...patch }).success).toBe(false)
  })
})

describe('AnswerSchema', () => {
  it.each<Answer>([
    { questionId: 'q_1', choiceId: 'c2', source: 'user' },
    { questionId: 'q_1', text: 'The one from Monday', source: 'user' },
    { questionId: 'q_1', pickedForMe: true, source: 'user' },
    { questionId: 'q_1', choiceId: 'c1', source: 'assumed' },
  ])('accepts %j', (answer) => {
    expect(AnswerSchema.parse(answer)).toEqual(answer)
  })

  it.each([
    ['an empty user answer', { questionId: 'q_1', source: 'user' }],
    ['an unknown source', { questionId: 'q_1', choiceId: 'c1', source: 'model' }],
  ])('rejects %s', (_label, value) => {
    expect(AnswerSchema.safeParse(value).success).toBe(false)
  })
})

describe('validateAnswer', () => {
  it('returns a matching answer', () => {
    const answer: Answer = { questionId: 'q_1', choiceId: 'c2', source: 'user' }
    expect(validateAnswer(question, answer)).toEqual(answer)
  })

  it.each<[string, Answer]>([
    ['another question', { questionId: 'q_9', choiceId: 'c1', source: 'user' }],
    ['an unknown choice', { questionId: 'q_1', choiceId: 'c9', source: 'user' }],
  ])('rejects an answer to %s', (_label, answer) => {
    expect(codeOf(() => validateAnswer(question, answer))).toBe('validation')
  })

  it('rejects free text when the question does not allow it', () => {
    const closed: Question = { ...question, freeText: false }
    const answer: Answer = { questionId: 'q_1', text: 'other', source: 'user' }
    expect(codeOf(() => validateAnswer(closed, answer))).toBe('validation')
  })
})
