import type { ModelInfo, ModelProfile } from '@sirus/contracts'
import { parseParameterBillions } from '@sirus/models'
import type { ModelView } from './routing.js'

/** Below about this many billion parameters a model fumbles a screen full of controls. */
export const MIN_COMPUTER_PARAMS_B = 7

/** About how many bytes a billion parameters take on disk at the usual 4-bit quantization. */
const BYTES_PER_BILLION = 0.7e9

/** Returned when no loaded model is strong enough: the caller says so instead of running a weak one. */
export const NO_COMPUTER_MODEL = 'none' as const

export const NO_COMPUTER_MODEL_MESSAGE =
  'Computer use needs a model of about 7B or more, and none is loaded that is big enough. ' +
  'Nothing was changed. Load a larger model (Settings › Models) or pick one for this chat, then ask again.'

const billions = (info: ModelInfo): number =>
  parseParameterBillions(info.parameterSize) ?? info.sizeBytes / BYTES_PER_BILLION

/** Big enough, and (when probed) able to call tools. */
export function isStrongEnough(info: ModelInfo, profile: ModelProfile | undefined): boolean {
  if (profile?.callMode === 'chatOnly') return false
  return billions(info) >= MIN_COMPUTER_PARAMS_B
}

export interface ComputerModelInput {
  readonly parent: ModelInfo
  readonly parentProfile: ModelProfile | undefined
  readonly view: ModelView | undefined
}

/**
 * The model the computer sub-agent runs on: the chat's own when it is strong enough, else the
 * strongest tool-capable chat model that is already loaded. Nothing is loaded or unloaded, so
 * another app's models stay exactly where they are.
 */
export function computerModelFor(input: ComputerModelInput): string {
  const { parent, parentProfile, view } = input
  if (isStrongEnough(parent, parentProfile)) return parent.name
  if (view === undefined) return NO_COMPUTER_MODEL
  const names = new Set(view.loaded.map((model) => model.name))
  const [best] = view.roster
    .filter((info) => names.has(info.name) && isStrongEnough(info, view.profiles.get(info.name)))
    .sort((a, b) => billions(b) - billions(a))
  return best?.name ?? NO_COMPUTER_MODEL
}
