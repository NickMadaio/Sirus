import type { ModelInfo, ModelTier, Question } from '@sirus/contracts'
import { DEFAULT_KV_BYTES_PER_TOKEN, estimateLoadBytes } from '@sirus/provider'
import {
  decideCold,
  pickModel,
  retryQuestion,
  tierOf,
  type ModelPick,
  type ModelRole,
} from '@sirus/router'
import type { Assembly } from './assemble.js'
import { planColdLoad } from './load-guard.js'
import type { Routed, Routing, ModelView } from './routing.js'
import { planTarget, resolveTarget, type TargetInput, type TurnTarget } from './target.js'

/** A model that is not loaded, with what it takes to load it, and how to set it up on a yes. */
export interface ColdOffer {
  readonly question: Question
  /** Load the model and return the target to run on. Only called after the user said yes. */
  accept(signal?: AbortSignal): Promise<TurnTarget>
  /** Nothing else can run (no model is loaded): anything but a yes that works ends the turn. */
  readonly required?: boolean
}

export interface Selection {
  /** What runs now: a loaded model (or one the user pre-approved loading). */
  readonly target: TurnTarget
  readonly cold: ColdOffer | undefined
  /** Plain lines for the user, shown before the run (why a model was not used). */
  readonly notes: readonly string[]
}

export interface SelectInput {
  readonly assembly: Assembly
  readonly routing: Routing
  readonly routed: Routed
  readonly targetInput: TargetInput
  /** The target the turn would use without a router: the named model, else the default. */
  readonly base: TurnTarget
  readonly allowColdLoad: boolean
}

const MS_PER_SECOND = 1000

/** Load speed measured for this model on this machine, if its profile has it. */
function measuredMsPerGB(coldLoadSec: number, memoryGB: number): number | undefined {
  return coldLoadSec > 0 && memoryGB > 0 ? (coldLoadSec * MS_PER_SECOND) / memoryGB : undefined
}

interface ColdAssessment {
  readonly plan: ReturnType<typeof planColdLoad>
  readonly usesBytes: number
}

async function assessCold(
  input: SelectInput,
  view: ModelView,
  name: string,
): Promise<ColdAssessment> {
  const { info, numCtx, profile } = await planTarget(
    input.targetInput,
    name,
    view.roster,
    view.loaded,
  )
  const msPerGB = measuredMsPerGB(profile.coldLoadSec, profile.memoryGB)
  const plan = planColdLoad({
    info,
    numCtx,
    loaded: view.loaded,
    roster: view.roster,
    totalMemBytes: input.assembly.totalMemBytes,
    allowLoad: false,
    ...(msPerGB === undefined ? {} : { loadMsPerGB: msPerGB }),
  })
  return { plan, usesBytes: estimateLoadBytes(info.sizeBytes, numCtx, DEFAULT_KV_BYTES_PER_TOKEN) }
}

const loadTarget = (input: SelectInput, name: string, allowLoad: boolean): Promise<TurnTarget> =>
  resolveTarget({ ...input.targetInput, model: name, allowLoad, numCtx: undefined })

async function coldSelection(input: SelectInput, view: ModelView, pick: ModelPick) {
  const { base, assembly } = input
  const { plan, usesBytes } = await assessCold(input, view, pick.name)
  const decision = decideCold({
    model: pick.name,
    plan,
    usesBytes,
    fallback: base.info.name,
    questionId: assembly.idGen.next('question'),
  })
  if (decision.kind === 'use') return { target: await loadTarget(input, pick.name, false) }
  if (decision.kind === 'fallback') return { target: base, notes: [decision.note] }
  const cold: ColdOffer = {
    question: decision.question,
    accept: () => loadTarget(input, pick.name, true),
  }
  return { target: base, cold, notes: [] }
}

/**
 * Orchestrator mode: the model for the routed role. A loaded model that fits is used as is. A
 * cold one is offered by question (or loaded without asking if the user pre-approved loading);
 * a refused load falls back to the base model with a note. Never loads or evicts on its own.
 */
export async function selectTarget(input: SelectInput): Promise<Selection> {
  const { routed, base } = input
  const none = { target: base, cold: undefined, notes: [] }
  const view = routed.view
  if (view === undefined) return none
  const role = routed.decision.role
  const pick = pickModel({
    role,
    roster: view.roster,
    loaded: view.loaded,
    profiles: view.profiles,
    ...(input.routing.roles === undefined ? {} : { settingsRoles: input.routing.roles }),
  })
  if (pick === undefined) {
    return {
      ...none,
      notes: [`No installed model fits the ${role} role; using ${base.info.name}.`],
    }
  }
  if (pick.name === base.info.name) return none
  if (pick.isLoaded) return { ...none, target: await loadTarget(input, pick.name, false) }
  if (input.allowColdLoad) return { ...none, target: await loadTarget(input, pick.name, true) }
  const chosen = await coldSelection(input, view, pick)
  return { cold: undefined, notes: [], ...chosen }
}

const TIER_ORDER: readonly ModelTier[] = ['small', 'standard', 'large']

/** The model above `current` in size to offer for a retry, if one is installed. */
export function largerPick(
  view: ModelView,
  current: ModelInfo,
  roles: Parameters<typeof pickModel>[0]['settingsRoles'],
): ModelPick | undefined {
  const rank = TIER_ORDER.indexOf(tierOf(current, view.profiles.get(current.name)))
  const above: readonly ModelRole[] = TIER_ORDER.slice(rank + 1)
  const roster = view.roster.filter((info) => info.name !== current.name)
  for (const role of above) {
    const pick = pickModel({
      role,
      roster,
      loaded: view.loaded,
      profiles: view.profiles,
      ...(roles === undefined ? {} : { settingsRoles: roles }),
    })
    if (pick !== undefined && TIER_ORDER.indexOf(pick.tier) > rank) return pick
  }
  return undefined
}

/** After a struggling run: the question offering a retry with a larger model, if any fits. */
export async function escalationOffer(
  input: SelectInput,
  current: string,
  sideEffectCalls: number,
): Promise<ColdOffer | undefined> {
  const view = input.routed.view
  const info = view?.roster.find((model) => model.name === current)
  if (view === undefined || info === undefined) return undefined
  const pick = largerPick(view, info, input.routing.roles)
  if (pick === undefined) return undefined
  const questionId = input.assembly.idGen.next('question')
  const base = { model: pick.name, fallback: current, questionId, sideEffectCalls }
  if (pick.isLoaded) {
    return {
      question: retryQuestion(base),
      accept: () => loadTarget(input, pick.name, false),
    }
  }
  const { plan, usesBytes } = await assessCold(input, view, pick.name)
  if (plan.action === 'refuse') return undefined
  const cold = { estimateMs: plan.estimateMs, usesBytes }
  return {
    question: retryQuestion({ ...base, cold }),
    accept: () => loadTarget(input, pick.name, true),
  }
}
