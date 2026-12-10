import type { LoadedModel, ModelInfo } from '@sirus/contracts'
import {
  askDecision,
  type ChoiceAnswer,
  type DecisionAnswer,
  type DecisionBackend,
  type DecisionQuestion,
  type ScoreAnswer,
} from '@sirus/decision'
import type { ModelRole, RouterSkill } from '@sirus/router'
import { formatBytes } from './format-bytes.js'

export const DEFAULT_MIN_CONFIDENCE = 0.55
export const DEFAULT_TIMEOUT_MS = 1500
/** How far along the "needs a question first" scale a request must score to be asked about. */
const CLARIFY_AT = 0.65
const MAX_TEXT_CHARS = 1500

export interface DecisionRoutingDeps {
  readonly backend: DecisionBackend
  readonly model: string
  /** An answer under this confidence is ignored and the rule router decides that part. */
  readonly minConfidence: number
  /** The whole call's budget; over it, the rule router decides. */
  readonly timeoutMs: number
  /** Ask twice with reversed options and average (see `askDecision`). */
  readonly shuffle: boolean
}

/** What the decision model needs to know about this turn. */
export interface DecisionContext {
  readonly text: string
  readonly gitRepo: boolean
  readonly skills: readonly string[]
  readonly computerOn: boolean
  /** A skill the user named: it is not asked. */
  readonly explicitSkill: RouterSkill | undefined
  readonly roster: readonly ModelInfo[]
  readonly loaded: readonly LoadedModel[]
}

/** What the decision model settled. A part it was not sure about is left undefined. */
export interface DecisionRecord {
  readonly model: string
  readonly skill: RouterSkill | undefined
  readonly role: ModelRole | undefined
  /** Stay on the model that would run anyway. */
  readonly stay: boolean
  /** The request is too vague to start: ask one question first. */
  readonly clarify: boolean
  /** The confidence of the skill pick, else of the model pick. */
  readonly confidence: number
}

const SKILL_OPTIONS: Readonly<Record<string, string>> = {
  chat: 'Conversation or a question that needs no tools',
  research: 'Look things up on the web and report back',
  code: 'Read, write or run code, files, the shell or git',
  computer: 'Operate apps on this Mac: open, click, type, read the screen',
}
const SKILL_NAMES = ['chat', 'research', 'code', 'computer'] as const

const MODEL_OPTIONS = {
  small: 'A short or simple request a small, fast model handles',
  standard: 'Analysis, writing or anything that needs a mid-size model',
  coder: 'Writing or fixing code',
  vision: 'Reading images',
  stay: 'Keep the model already in use',
} as const
const ROLE_NAMES = ['small', 'standard', 'coder', 'vision'] as const

const isSkill = (name: string): name is RouterSkill => SKILL_NAMES.some((known) => known === name)
const isRole = (name: string): name is ModelRole => ROLE_NAMES.some((known) => known === name)

function modelLine(model: ModelInfo | LoadedModel): string {
  return `${model.name} (${formatBytes(model.sizeBytes)})`
}

/** The compact state sent with the questions. */
export function stateFor(context: DecisionContext): string {
  const list = (models: readonly (ModelInfo | LoadedModel)[]): string =>
    models.length === 0 ? 'none' : models.map(modelLine).join(', ')
  return [
    `Request: ${context.text.slice(0, MAX_TEXT_CHARS)}`,
    `Project: ${context.gitRepo ? 'a git repository' : 'a plain folder'}`,
    `Skills available: ${context.skills.join(', ')}`,
    `Computer use: ${context.computerOn ? 'on' : 'off'}`,
    `Loaded models: ${list(context.loaded)}`,
    `Installed models: ${list(context.roster)}`,
  ].join('\n')
}

export function questionsFor(context: DecisionContext): Record<string, DecisionQuestion> {
  const skills = SKILL_NAMES.filter((name) => name !== 'computer' || context.computerOn)
  const asked: Record<string, DecisionQuestion> = {}
  if (context.explicitSkill === undefined) {
    asked.skill = {
      type: 'choice',
      instructions: 'Which skill should handle this request?',
      criteria: Object.fromEntries(skills.map((name) => [name, SKILL_OPTIONS[name] ?? null])),
    }
  }
  asked.model = {
    type: 'choice',
    instructions: 'Which kind of model should answer this request?',
    criteria: { ...MODEL_OPTIONS },
  }
  asked.clarify = {
    type: 'score',
    instructions:
      'Is the request clear enough to start, or must the user be asked something first?',
    criteria: ['Clear enough to start', 'Missing something that must be asked first'],
  }
  return asked
}

function confident(answer: DecisionAnswer | undefined, min: number): ChoiceAnswer | undefined {
  return answer?.type === 'choice' && answer.confidence >= min ? answer : undefined
}

function clarifies(answer: DecisionAnswer | undefined, min: number): boolean {
  const score: ScoreAnswer | undefined = answer?.type === 'score' ? answer : undefined
  return score !== undefined && score.confidence >= min && score.score >= CLARIFY_AT
}

/**
 * One call to the decision model, several questions. Any failure, a timeout, or answers that are
 * all unsure gives `undefined`, and the rule router decides alone.
 */
export async function askRoutingDecision(
  deps: DecisionRoutingDeps,
  context: DecisionContext,
  signal?: AbortSignal,
): Promise<DecisionRecord | undefined> {
  const budget = AbortSignal.timeout(deps.timeoutMs)
  try {
    const response = await askDecision({
      backend: deps.backend,
      model: deps.model,
      state: stateFor(context),
      questions: questionsFor(context),
      shuffle: deps.shuffle,
      signal: signal === undefined ? budget : AbortSignal.any([signal, budget]),
    })
    // A cancelled or over-budget call is not trusted even if a backend answered anyway.
    if (signal?.aborted === true || budget.aborted) return undefined
    const skillAnswer = confident(response.answers.skill, deps.minConfidence)
    const modelAnswer = confident(response.answers.model, deps.minConfidence)
    const skill =
      skillAnswer !== undefined && isSkill(skillAnswer.choice) ? skillAnswer.choice : undefined
    const picked = modelAnswer?.choice
    const stay = picked === 'stay'
    const role = picked !== undefined && isRole(picked) ? picked : undefined
    const clarify = clarifies(response.answers.clarify, deps.minConfidence)
    if (skill === undefined && role === undefined && !stay && !clarify) return undefined
    const confidence = (skill === undefined ? modelAnswer : skillAnswer)?.confidence ?? 0
    return { model: deps.model, skill, role, stay, clarify, confidence }
  } catch {
    return undefined
  }
}

/** The line shown under "Worked for": who routed the turn, and where it went. */
export function routeNote(record: DecisionRecord, target: string): string {
  const where = record.skill === undefined ? target : `${record.skill} on ${target}`
  const percent = String(Math.round(record.confidence * 100))
  const ask = record.clarify ? ', asking first' : ''
  return `Routed by ${record.model} → ${where} (${percent}%${ask})`
}
