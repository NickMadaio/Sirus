import type { ModelInfo, ModelProfile } from '@sirus/contracts'
import { parseParameterBillions } from '@sirus/models'
import type { ModelView } from './routing.js'

/** Below about this many billion parameters a model fumbles a screen full of controls. */
export const MIN_COMPUTER_PARAMS_B = 7

/** Returned when no loaded model is strong enough: the caller says so instead of running a weak one. */
export const NO_COMPUTER_MODEL = 'none' as const

export const NO_COMPUTER_MODEL_MESSAGE =
  'Computer use needs a model of about 7B or more, and none is loaded that is big enough. ' +
  'Nothing was changed. Load a larger model (Settings › Models) or pick one for this chat, then ask again.'

/** Bits per weight for the quantizations Ollama reports; undefined for one it does not know. */
function bitsPerWeight(quantization: string | undefined): number | undefined {
  const text = (quantization ?? '').toLowerCase()
  if (text.includes('f32')) return 32
  if (/bf16|f16/.test(text)) return 16
  if (text.includes('fp4')) return 4.5
  const bits = /^i?q(\d)/.exec(text)?.[1]
  if (bits === undefined) return undefined
  const base = Number(bits)
  // K and IQ quantizations carry scales on top of the bits; plain Q8_0 is 8.5.
  return base === 8 ? 8.5 : base + 0.85
}

/** Billions of parameters: as reported, else from the file size and its quantization, else unknown (0). */
function billions(info: ModelInfo): number {
  const reported = parseParameterBillions(info.parameterSize)
  if (reported !== undefined) return reported
  const bits = bitsPerWeight(info.quantization)
  return bits === undefined ? 0 : (info.sizeBytes * 8) / bits / 1e9
}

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
