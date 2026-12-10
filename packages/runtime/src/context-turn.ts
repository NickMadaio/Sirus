import { SirusError, type LoadedModel, type ModelProvider, type Question } from '@sirus/contracts'
import { CANCEL_CHOICE_ID, LOAD_CHOICE_ID } from '@sirus/router'
import {
  contextAdvice,
  holdsTurn,
  neededContext,
  tooSmallMessage,
  type ChosenContext,
  type PromptParts,
} from './context-guard.js'
import { formatBytes } from './format-bytes.js'
import { loadFit } from './load-fit.js'
import type { ModelLoader } from './model-loader.js'
import type { ColdOffer, Selection, SelectInput } from './orchestration.js'
import type { RosterCache } from './roster-cache.js'
import { resolveTarget, type TurnTarget } from './target.js'
import type { Ownership } from '@sirus/models'

export interface ContextTurnDeps {
  readonly provider: Pick<ModelProvider, 'loadedModels'>
  readonly select: SelectInput
  readonly ownership: Ownership
  readonly roster: RosterCache
  readonly loader: Pick<ModelLoader, 'assess'>
  readonly totalMemBytes: number
  readonly availableMemBytes: () => Promise<number>
  readonly nextQuestionId: () => string
  /** The user named the model: it is never swapped for another without their say. */
  readonly userNamed: boolean
}

const thousands = (n: number): string => n.toLocaleString('en-US')

const chosenOf = (target: TurnTarget): ChosenContext => ({
  name: target.info.name,
  numCtx: target.numCtx,
  maxContext: target.maxContext,
  loaded: !target.coldLoad,
})

/**
 * Whether a model that a yes would switch to can hold the turn. Throws a plain refusal when it
 * cannot, so the turn carries on as it was instead of sending a prompt that cannot fit.
 */
export function requireContext(target: TurnTarget, parts: PromptParts): void {
  const needed = neededContext(parts, target.numCtx)
  if (holdsTurn(parts, target.numCtx)) return
  const message = tooSmallMessage({ model: target.info.name, have: target.numCtx, needed })
  throw new SirusError('context_overflow', message)
}

async function reloadOffer(
  deps: ContextTurnDeps,
  target: TurnTarget,
  parts: PromptParts,
  numCtx: number,
): Promise<ColdOffer> {
  const needed = neededContext(parts, numCtx)
  const { select } = deps
  const name = target.info.name
  const details = await deps.roster.show(name).catch(() => undefined)
  const own = select.routed.view?.resident.find((model) => model.name === name)
  const available = (await deps.availableMemBytes()) + (own?.sizeBytes ?? 0)
  const fit = loadFit({
    sizeBytes: target.info.sizeBytes,
    numCtx,
    resident: (select.routed.view?.resident ?? []).filter((model) => model.name !== name),
    totalMemBytes: deps.totalMemBytes,
    availableBytes: available,
    kvBytesPerToken: details?.kvBytesPerToken,
  })
  if (!fit.fits) {
    const why = `A window of ${thousands(numCtx)} would need about ${formatBytes(fit.neededBytes)}, and only ${formatBytes(fit.roomBytes)} is free.`
    throw new SirusError(
      'context_overflow',
      tooSmallMessage({ model: name, have: target.numCtx, needed, why }),
    )
  }
  const question: Question = {
    id: deps.nextQuestionId(),
    prompt:
      `${name} is loaded with room for ${thousands(target.numCtx)} tokens, but this turn needs about ` +
      `${thousands(needed)}. Reload it with room for ${thousands(numCtx)}? It will use about ` +
      `${formatBytes(fit.neededBytes)}.`,
    choices: [
      { id: LOAD_CHOICE_ID, label: 'Reload it' },
      { id: CANCEL_CHOICE_ID, label: 'Cancel' },
    ],
    defaultChoiceId: CANCEL_CHOICE_ID,
  }
  return {
    question,
    accept: () => resolveTarget({ ...select.targetInput, model: name, allowLoad: true, numCtx }),
    required: true,
  }
}

/**
 * What is in memory now, and which of it can take the turn: a chat model (not an embedding one)
 * whose profile does not say it is chat-only. From the router's look, or a fresh one.
 */
async function alternatives(
  deps: ContextTurnDeps,
): Promise<{ readonly loaded: readonly LoadedModel[]; readonly usable: ReadonlySet<string> }> {
  const view = deps.select.routed.view
  if (view !== undefined) {
    const usable = view.roster
      .filter((info) => view.profiles.get(info.name)?.callMode !== 'chatOnly')
      .map((info) => info.name)
    return { loaded: view.loaded, usable: new Set(usable) }
  }
  const { provider } = deps.select.targetInput
  const [loaded, listed] = await Promise.all([
    deps.provider.loadedModels().catch(() => []),
    deps.roster.list().catch(() => []),
  ])
  const flags = await Promise.all(
    loaded.map(async (model) => {
      const details = await deps.roster.show(model.name).catch(() => undefined)
      if (details === undefined || details.capabilities.embedding) return []
      const info = listed.find((entry) => entry.name === model.name)
      const profile =
        info === undefined
          ? undefined
          : await deps.select.targetInput.profiles
              .readFresh({ digest: info.digest, runtimeId: provider.id, model: info.name })
              .catch(() => undefined)
      return profile?.callMode === 'chatOnly' ? [] : [model.name]
    }),
  )
  return { loaded, usable: new Set(flags.flat()) }
}

/** The same model planned for a larger first load; a refusal (memory) is explained plainly. */
async function largerLoad(
  select: SelectInput,
  target: TurnTarget,
  numCtx: number,
): Promise<TurnTarget> {
  try {
    // The guard has decided the turn goes ahead on this load, so it is recorded as the load to come.
    return await resolveTarget({ ...select.targetInput, model: target.info.name, numCtx })
  } catch (error) {
    const why = error instanceof Error ? error.message : 'It would not fit in memory.'
    throw new SirusError(
      'context_overflow',
      tooSmallMessage({
        model: target.info.name,
        have: target.numCtx,
        needed: numCtx,
        why: `A window of ${thousands(numCtx)} cannot be loaded: ${why}`,
      }),
    )
  }
}

/**
 * Before the first request: the turn's window must hold its prompt and a reply. A target that
 * cannot is replaced by another loaded model that can, or (for a model SIRUS loaded) a reload at
 * a larger window is asked first, or the turn stops with a plain explanation. Nothing is sent
 * that cannot fit, and nothing is loaded or unloaded without a yes.
 */
export async function guardSelection(
  deps: ContextTurnDeps,
  selection: Selection,
  parts: PromptParts,
): Promise<Selection> {
  // The target is only a stand-in until a yes: the model that will run is checked on that yes.
  if (selection.cold?.required === true) return selection
  if (holdsTurn(parts, selection.target.numCtx)) return selection
  const { select } = deps
  const { loaded, usable } = await alternatives(deps)
  const advice = contextAdvice({
    parts,
    chosen: chosenOf(selection.target),
    loaded,
    owned: deps.ownership.ownedNames(),
    usable: (name) => usable.has(name),
    userNamed: deps.userNamed,
  })
  switch (advice.kind) {
    case 'fits':
      return selection
    case 'explain':
      throw new SirusError('context_overflow', advice.message)
    case 'use_other': {
      const from = selection.target.info.name
      const target = await resolveTarget({
        ...select.targetInput,
        model: advice.model,
        allowLoad: false,
        numCtx: undefined,
      })
      const note =
        `${from} has room for ${thousands(selection.target.numCtx)} tokens, too little for this turn. ` +
        `Using ${advice.model}, which is already loaded with room for ${thousands(advice.numCtx)}.`
      return { target, cold: undefined, notes: [...selection.notes, note] }
    }
    case 'load': {
      const target = await largerLoad(select, selection.target, advice.numCtx)
      const note =
        `${target.info.name} would have loaded with room for ${thousands(selection.target.numCtx)} ` +
        `tokens, too little for this turn. Loading it with room for ${thousands(advice.numCtx)}.`
      return { target, cold: undefined, notes: [...selection.notes, note] }
    }
    case 'reload': {
      const cold = await reloadOffer(deps, selection.target, parts, advice.numCtx)
      return { ...selection, cold }
    }
  }
}
