import type { CallMode } from '@sirus/contracts'
import { chatOnlyMode } from './chat-only.js'
import { jsonMode } from './json.js'
import { nativeMode } from './native.js'
import { textMode } from './text.js'
import type { CallModeStrategy } from './types.js'

const STRATEGIES: Readonly<Record<CallMode, CallModeStrategy>> = Object.freeze({
  native: nativeMode,
  json: jsonMode,
  text: textMode,
  chatOnly: chatOnlyMode,
})

/** The strategy for a call mode. */
export function strategyFor(mode: CallMode): CallModeStrategy {
  return STRATEGIES[mode]
}

export { actionSchema } from './json.js'
export type { CallModeStrategy, ModelReply, ParsedReply, RequestState } from './types.js'
