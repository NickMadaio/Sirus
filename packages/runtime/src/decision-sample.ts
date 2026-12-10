import {
  CLARIFY_MIN_YES,
  askDecision,
  rankChoice,
  type DecisionAnswer,
  type DecisionBackend,
} from '@sirus/decision'
import { questionsFor, stateFor, type DecisionContext } from './decision-routing.js'

/** The request the Test button sends: clearly a research job. */
export const SAMPLE_REQUEST = 'Find the three best-reviewed laptops under $1000 and compare them.'

export interface SamplePick {
  readonly choice: string
  readonly confidence: number
}

export interface SampleResult {
  readonly model: string
  readonly sample: string
  readonly skill: SamplePick
  readonly role: SamplePick
  readonly clarify: boolean
  readonly ms: number
}

const SAMPLE_CONTEXT: DecisionContext = {
  text: SAMPLE_REQUEST,
  gitRepo: false,
  skills: ['chat', 'research', 'code'],
  computerOn: false,
  explicitSkill: undefined,
  roster: [],
  loaded: [],
}

/** The top option and its probability: the figure the turn's gates compare, not the entropy one. */
function pick(answer: DecisionAnswer | undefined): SamplePick {
  const ranked = rankChoice(answer)
  if (ranked === undefined) throw new Error('The decision model did not answer a question.')
  return { choice: ranked.choice, confidence: ranked.probability }
}

/**
 * One sample decision, with nothing hidden: the answers as the model gave them, whatever their
 * confidence. It throws when the call fails, so the page can say why.
 */
export async function sampleDecision(input: {
  readonly backend: DecisionBackend
  readonly model: string
  readonly signal?: AbortSignal
  readonly now?: () => number
}): Promise<SampleResult> {
  const now = input.now ?? Date.now
  const started = now()
  const response = await askDecision({
    backend: input.backend,
    model: input.model,
    state: stateFor(SAMPLE_CONTEXT),
    questions: questionsFor(SAMPLE_CONTEXT),
    shuffle: true,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  })
  const clarify = response.answers.clarify
  return {
    model: input.model,
    sample: SAMPLE_REQUEST,
    skill: pick(response.answers.skill),
    role: pick(response.answers.model),
    clarify: clarify?.type === 'noul' && clarify.noul >= CLARIFY_MIN_YES,
    ms: Math.max(0, Math.round(now() - started)),
  }
}
