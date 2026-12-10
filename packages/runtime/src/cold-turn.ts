import { SirusError, type LoadedModel, type Question } from '@sirus/contracts'
import { CANCEL_CHOICE_ID, KEEP_CHOICE_ID, LOAD_CHOICE_ID } from '@sirus/router'
import { estimateColdLoadMs } from '@sirus/models'
import { formatBytes } from './format-bytes.js'
import type { ModelLoader, LoadAssessment } from './model-loader.js'
import { WontFitError, wontFitError } from './model-loader.js'
import type { ColdOffer } from './orchestration.js'
import { chooseStarter, noStarterError } from './starter-model.js'
import { LoadRefusedError, resolveTarget, type TargetInput, type TurnTarget } from './target.js'

/** What a turn starts from when its model is not loaded. */
export interface ColdBase {
  /** What runs if the offer is declined: a loaded model, or a stand-in when none is loaded. */
  readonly base: TurnTarget
  readonly cold: ColdOffer
}

export interface ColdBaseInput {
  readonly targetInput: TargetInput
  readonly loader: ModelLoader
  /** The refusal `resolveTarget` raised for the unloaded model. */
  readonly refused: LoadRefusedError
  readonly questionId: string
  /** Looks at what is resident, and says whether a model is only for embeddings. */
  readonly isChatModel: (name: string) => Promise<boolean>
}

const loadedTarget = (input: TargetInput, name: string): Promise<TurnTarget> =>
  resolveTarget(
    { ...input, model: name, allowLoad: false, numCtx: undefined },
    { deferRecord: true },
  )

/** The first loaded chat model that can carry the turn, or nothing when none is loaded. */
async function loadedFallback(input: ColdBaseInput): Promise<TurnTarget | undefined> {
  const resident: readonly LoadedModel[] = await input.targetInput.provider.loadedModels()
  for (const model of resident) {
    if (!(await input.isChatModel(model.name).catch(() => false))) continue
    const target = await loadedTarget(input.targetInput, model.name).catch(() => undefined)
    if (target !== undefined) return target
  }
  return undefined
}

/** Said when the context was lowered to make the load fit, so the smaller window is no surprise. */
function contextNote(found: LoadAssessment): string {
  if (found.reducedFrom === undefined) return ''
  return ` To fit, it will run with a ${formatTokens(found.numCtx)}-token context instead of ${formatTokens(found.reducedFrom)}.`
}

const formatTokens = (tokens: number): string =>
  tokens % 1024 === 0 ? `${String(tokens / 1024)}K` : String(tokens)

function loadQuestion(found: LoadAssessment, fallback: string | undefined, id: string): Question {
  const seconds = Math.max(1, Math.round(estimateColdLoadMs(found.info.sizeBytes) / 1000))
  const prompt =
    `Load ${found.info.name}? It isn't loaded: it needs about ${formatBytes(found.neededBytes)} ` +
    `and ${formatBytes(found.fit.roomBytes)} is free right now. Loading takes about ${String(seconds)} s.` +
    contextNote(found)
  const no =
    fallback === undefined
      ? { id: CANCEL_CHOICE_ID, label: 'Cancel' }
      : { id: KEEP_CHOICE_ID, label: `Use ${fallback} instead` }
  return {
    id,
    prompt,
    choices: [{ id: LOAD_CHOICE_ID, label: 'Load it' }, no],
    defaultChoiceId: no.id,
  }
}

function wontFitQuestion(found: LoadAssessment, fallback: string, id: string): Question {
  const reason = wontFitError(found).message
  const prompt = `${reason} Use ${fallback}, which is already loaded, instead?`
  return {
    id,
    prompt,
    choices: [
      { id: KEEP_CHOICE_ID, label: `Use ${fallback} instead` },
      { id: CANCEL_CHOICE_ID, label: 'Cancel' },
    ],
    defaultChoiceId: KEEP_CHOICE_ID,
  }
}

/** Why a yes could not load: a new refusal, in the user's terms, with the numbers when it did not fit. */
function loadFailure(model: string, error: unknown): Error {
  if (error instanceof WontFitError) {
    return new Error(
      `Couldn't load ${model}: ${error.message.replace(`${model} needs`, 'it needs')}`,
    )
  }
  const reason = error instanceof Error ? error.message : String(error)
  return error instanceof SirusError && error.code === 'cancelled'
    ? error
    : new Error(`Couldn't load ${model}: ${reason}`)
}

/**
 * The turn asked for a model that is not loaded. A model that fits is offered for loading (a yes
 * loads it through the loader, so it is SIRUS's); one that does not fit is explained and a loaded
 * model offered instead, or refused when nothing is loaded. Nothing is loaded without a yes.
 */
export async function resolveColdBase(input: ColdBaseInput): Promise<ColdBase> {
  const { targetInput, loader, refused } = input
  const model = refused.model
  if (model === undefined) throw refused
  const [found, fallback] = await Promise.all([
    loader.assess(model, targetInput.numCtx),
    loadedFallback(input),
  ])
  if (!found.fit.fits) {
    if (fallback === undefined) throw wontFitError(found)
    const question = wontFitQuestion(found, fallback.info.name, input.questionId)
    return { base: fallback, cold: { question, accept: () => Promise.resolve(fallback) } }
  }
  const question = loadQuestion(found, fallback?.info.name, input.questionId)
  const accept = async (signal?: AbortSignal): Promise<TurnTarget> => {
    await loader.load(model, targetInput.numCtx, signal).catch((error: unknown) => {
      throw loadFailure(model, error)
    })
    return loadedTarget(targetInput, model)
  }
  if (fallback !== undefined) return { base: fallback, cold: { question, accept } }
  // Nothing is loaded: the stand-in is never run, because a no ends the turn.
  const standIn = await resolveTarget(
    { ...targetInput, model, allowLoad: true, numCtx: found.numCtx },
    { deferRecord: true },
  )
  return { base: standIn, cold: { question, accept, required: true } }
}

export interface StarterBaseInput extends Omit<ColdBaseInput, 'refused'> {
  /** The model the user assigned to this turn's role, and SIRUS's built-in model. */
  readonly roleModel: string | undefined
  readonly builtinModel: string | undefined
}

/**
 * The turn named no model and none is loaded: pick one that is installed and fits (the role's
 * model, the built-in model, else the smallest) and offer to load it. A turn the user allowed to
 * load on its own just runs on it. With nothing that fits, the error says what to do.
 */
export async function resolveStarterBase(
  input: StarterBaseInput,
): Promise<ColdBase | { readonly base: TurnTarget; readonly cold: undefined }> {
  const { targetInput, loader } = input
  const roster = await (targetInput.roster?.list() ?? targetInput.provider.listModels())
  const chosen = await chooseStarter({
    roster,
    roleModel: input.roleModel,
    builtinModel: input.builtinModel,
    isChatModel: input.isChatModel,
    assess: (name) => loader.assess(name, targetInput.numCtx),
  })
  if (chosen === undefined) throw noStarterError(roster.length)
  if (targetInput.allowLoad) {
    const { numCtx } = await loader.assess(chosen, targetInput.numCtx)
    const base = await resolveTarget(
      { ...targetInput, model: chosen, numCtx },
      { deferRecord: true },
    )
    return { base, cold: undefined }
  }
  const refused = new LoadRefusedError(`${chosen} is not loaded.`, 'cold_load', true, chosen)
  return resolveColdBase({ ...input, refused })
}
