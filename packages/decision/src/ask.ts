import type { DecisionBackend } from './backend.js'
import {
  type ChoiceAnswer,
  type ChoiceQuestion,
  type DecisionAnswer,
  type DecisionQuestion,
  type DecisionRequest,
  type DecisionResponse,
} from './schemas.js'

export interface AskInput {
  readonly backend: DecisionBackend
  readonly model: string
  readonly state: string
  readonly questions: Readonly<Record<string, DecisionQuestion>>
  /**
   * Ask the choice questions a second time with their options in reverse order and average the
   * two, because these models lean toward the option they read first. On unless false.
   */
  readonly shuffle?: boolean
  readonly signal?: AbortSignal
  readonly keepAlive?: string | number
}

const request = (input: AskInput, questions: DecisionRequest['questions']): DecisionRequest => ({
  model: input.model,
  state: input.state,
  questions,
  ...(input.keepAlive === undefined ? {} : { keep_alive: input.keepAlive }),
})

function reversed(question: ChoiceQuestion): ChoiceQuestion {
  return { ...question, criteria: Object.fromEntries(Object.entries(question.criteria).reverse()) }
}

/** The questions whose options can be reversed without changing their meaning. */
function reversible(questions: AskInput['questions']): DecisionRequest['questions'] {
  const entries = Object.entries(questions).flatMap(([name, question]) =>
    question.type === 'choice' ? [[name, reversed(question)] as const] : [],
  )
  return Object.fromEntries(entries)
}

/** 1 - H(p) / ln(N): 1 when one option has everything, 0 when all are equal. */
export function confidenceOf(probabilities: Readonly<Record<string, number>>): number {
  const values = Object.values(probabilities)
  if (values.length < 2) return 1
  const entropy = values.reduce((sum, p) => (p > 0 ? sum - p * Math.log(p) : sum), 0)
  return Math.min(1, Math.max(0, 1 - entropy / Math.log(values.length)))
}

function averageChoice(first: ChoiceAnswer, second: ChoiceAnswer): ChoiceAnswer {
  const probabilities = Object.fromEntries(
    Object.keys(first.probabilities).map((option) => [
      option,
      ((first.probabilities[option] ?? 0) + (second.probabilities[option] ?? 0)) / 2,
    ]),
  )
  // The first answer's order breaks a tie, as the backend itself does.
  const choice = Object.entries(probabilities).reduce((best, entry) =>
    entry[1] > best[1] ? entry : best,
  )[0]
  return { type: 'choice', choice, probabilities, confidence: confidenceOf(probabilities) }
}

function merge(first: DecisionResponse, second: DecisionResponse): DecisionResponse {
  const answers = Object.fromEntries(
    Object.entries(first.answers).map(([name, answer]): [string, DecisionAnswer] => {
      const other = second.answers[name]
      return answer.type === 'choice' && other?.type === 'choice'
        ? [name, averageChoice(answer, other)]
        : [name, answer]
    }),
  )
  return { ...first, answers }
}

/**
 * One decision, asked of any backend. With `shuffle` (the default) the choice questions go out a
 * second time, options reversed, in parallel, and the two answers are averaged. If only the second
 * call fails, the first answer stands.
 */
export async function askDecision(input: AskInput): Promise<DecisionResponse> {
  const first = input.backend.decide(request(input, input.questions), input.signal)
  const flipped = reversible(input.questions)
  if (input.shuffle === false || Object.keys(flipped).length === 0) return first
  const second = input.backend.decide(request(input, flipped), input.signal).catch(() => undefined)
  const [one, two] = await Promise.all([first, second])
  return two === undefined ? one : merge(one, two)
}
