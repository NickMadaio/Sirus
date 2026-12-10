import {
  CALL_MODES,
  type LoadedModel,
  type ModelInfo,
  type ModelProfile,
  type ModelTier,
} from '@sirus/contracts'
import { deriveTier } from '@sirus/models'
import type { ModelRole, RoleAssignments } from './types.js'

export interface PickModelInput {
  readonly role: ModelRole
  /** The chat models installed (embedding models are the caller's to leave out). */
  readonly roster: readonly ModelInfo[]
  /** What the runtime holds in memory right now. */
  readonly loaded: readonly LoadedModel[]
  /** Probed profiles by model name; a model without one is judged by its size. */
  readonly profiles: ReadonlyMap<string, ModelProfile>
  /** The models the user assigned to roles in settings. */
  readonly settingsRoles?: RoleAssignments
  /** The model needs to call tools (default true), so a `chatOnly` model does not fit. */
  readonly needsTools?: boolean
}

export type PickSource = 'loaded' | 'settings' | 'probed' | 'estimated'

export interface ModelPick {
  readonly name: string
  readonly tier: ModelTier
  readonly isLoaded: boolean
  readonly source: PickSource
  /** The role actually served; differs from the one asked for when it fell back. */
  readonly role: ModelRole
}

const CODER_HINT = /coder|codestral|codellama|codegemma|devstral|starcoder/i

/** Roles tried in order when the asked-for role has no fitting model. */
const FALLBACKS: Readonly<Record<ModelRole, readonly ModelRole[]>> = {
  small: ['small', 'standard', 'large'],
  standard: ['standard', 'large', 'small'],
  large: ['large', 'standard', 'small'],
  coder: ['coder', 'standard', 'large', 'small'],
  vision: ['vision'],
}

export const tierOf = (info: ModelInfo, profile: ModelProfile | undefined): ModelTier =>
  profile?.tier ?? deriveTier({ parameterSize: info.parameterSize, sizeBytes: info.sizeBytes })

function fitsRole(role: ModelRole, info: ModelInfo, profile: ModelProfile | undefined): boolean {
  if (role === 'vision') return profile?.vision === true
  if (role === 'coder') return CODER_HINT.test(`${info.name} ${info.family ?? ''}`)
  return tierOf(info, profile) === role
}

function usable(profile: ModelProfile | undefined, needsTools: boolean): boolean {
  return !(needsTools && profile?.callMode === 'chatOnly')
}

/**
 * A model SIRUS may pick on its own: one that was probed, or a plain library model. An unprobed
 * community fine-tune (`someone/name:tag`) is only ever used when it is loaded or the user
 * assigned it, because nothing is known about how it calls tools or how big its window is.
 */
function trusted({ info, profile }: Candidate): boolean {
  return profile !== undefined || !info.name.includes('/')
}

/** Better first: probed, then not too slow, then a stronger call mode, then faster. */
function quality(profile: ModelProfile | undefined, sizeBytes = 0): readonly number[] {
  // Unprobed models are all alike but for size: the smaller is the steadier, cheaper choice.
  if (profile === undefined) return [1, 0, CALL_MODES.length, 0, sizeBytes]
  const mode = CALL_MODES.indexOf(profile.callMode)
  return [0, profile.tooSlow ? 1 : 0, mode, -profile.tokensPerSec, 0]
}

function compareQuality(a: readonly number[], b: readonly number[]): number {
  const index = a.findIndex((value, i) => value !== b[i])
  return index < 0 ? 0 : (a[index] ?? 0) - (b[index] ?? 0)
}

interface Candidate {
  readonly info: ModelInfo
  readonly profile: ModelProfile | undefined
}

function candidates(input: PickModelInput): readonly Candidate[] {
  const needsTools = input.needsTools ?? true
  return input.roster
    .map((info) => ({ info, profile: input.profiles.get(info.name) }))
    .filter(({ profile }) => usable(profile, needsTools))
}

function toPick(candidate: Candidate, input: PickModelInput, source: PickSource, role: ModelRole) {
  const { info, profile } = candidate
  const isLoaded = input.loaded.some((model) => model.name === info.name)
  return {
    name: info.name,
    tier: tierOf(info, profile),
    isLoaded,
    source,
    role,
  } satisfies ModelPick
}

function forRole(input: PickModelInput, role: ModelRole): ModelPick | undefined {
  const fitting = candidates(input).filter(({ info, profile }) => fitsRole(role, info, profile))
  const isLoaded = (c: Candidate): boolean => input.loaded.some((m) => m.name === c.info.name)
  const loaded = fitting
    .filter(isLoaded)
    .sort((a, b) =>
      compareQuality(quality(a.profile, a.info.sizeBytes), quality(b.profile, b.info.sizeBytes)),
    )
  const [bestLoaded] = loaded
  if (bestLoaded !== undefined) return toPick(bestLoaded, input, 'loaded', role)
  const assigned = input.settingsRoles?.[role]
  const named = candidates(input).find(({ info }) => info.name === assigned)
  if (named !== undefined) return toPick(named, input, 'settings', role)
  const [best] = [...fitting]
    .filter(trusted)
    .sort((a, b) =>
      compareQuality(quality(a.profile, a.info.sizeBytes), quality(b.profile, b.info.sizeBytes)),
    )
  if (best === undefined) return undefined
  return toPick(best, input, best.profile === undefined ? 'estimated' : 'probed', role)
}

/**
 * The model that should serve a role. Prefers a model that is already loaded and fits (so
 * nothing is loaded for no reason), then the one the user assigned in settings, then the best
 * probed model of the tier. A role with no fitting model falls back to a neighbouring tier;
 * `vision` has no fallback. Names come from the roster and settings only.
 */
export function pickModel(input: PickModelInput): ModelPick | undefined {
  for (const role of FALLBACKS[input.role]) {
    const pick = forRole(input, role)
    if (pick !== undefined) return pick
  }
  return undefined
}
