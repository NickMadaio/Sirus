import type { ApprovalRequest } from '@sirus/contracts'
import { createStyle, type Style } from './style.js'

export interface CallRecord {
  readonly name: string
  readonly args: Readonly<Record<string, unknown>>
}

/** What the renderer remembers between events. Never mutated: each event returns a new one. */
export interface RenderState {
  readonly style: Style
  /** Show the user's message at `turn.started` (a replayed trace) or not (a live chat). */
  readonly showPrompt: boolean
  /** Open tool calls, by call id, until their result closes the card. */
  readonly calls: ReadonlyMap<string, CallRecord>
  /** The last approval card, so a verdict can name its items by number. */
  readonly approval: ApprovalRequest | undefined
}

export interface Rendered {
  readonly text: string
  readonly state: RenderState
}

export interface RenderOptions {
  readonly color: boolean
  readonly showPrompt: boolean
}

export function initialRenderState(options: RenderOptions): RenderState {
  return {
    style: createStyle(options.color),
    showPrompt: options.showPrompt,
    calls: new Map(),
    approval: undefined,
  }
}
