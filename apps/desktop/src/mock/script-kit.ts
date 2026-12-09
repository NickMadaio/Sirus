import type { TurnEventPayload } from '@sirus/contracts'

/** What a scripted turn can do: wait, ask the user, or stop early. */
export interface ScriptContext {
  readonly turnId: string
  readonly text: string
  readonly model: string
  readonly projectId: string
  readonly pause: (ms: number) => Promise<void>
  /** Resolves with the user's answer to the card just shown. */
  readonly awaitAnswer: () => Promise<AskReply>
  readonly cancelled: () => boolean
}

export type AskReply =
  | {
      readonly kind: 'approval'
      readonly approvedIds: readonly string[] | 'all' | 'none'
      readonly text?: string
    }
  | { readonly kind: 'question'; readonly choice?: string; readonly text?: string }

export type Script = (context: ScriptContext) => AsyncGenerator<TurnEventPayload, void>

export const MOCK_PROVIDER = 'ollama'

export function modelRef(name: string): { readonly provider: string; readonly name: string } {
  return { provider: MOCK_PROVIDER, name }
}

/** Keep call ids stable and readable inside one script. */
export function callId(turnId: string, n: number): string {
  return `${turnId}_call_${String(n)}`
}
