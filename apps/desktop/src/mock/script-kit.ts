import type { PermissionMode, TurnEventPayload } from '@sirus/contracts'

/** What a scripted turn can do: wait, ask the user, or stop early. */
export interface ScriptContext {
  readonly turnId: string
  readonly text: string
  readonly model: string
  readonly projectId: string
  /** The user skill the message was sent with, if any. */
  readonly userSkill?: string
  /** How much the chat asks first, as the real core would report it. */
  readonly permissionMode: PermissionMode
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

/** Time between pieces of a streamed answer: about the pace of a small local model. */
const DELTA_MS = 35

/** The answer in pieces of two words (and the spaces after them), joined back exactly. */
function pieces(text: string): readonly string[] {
  const words = text.match(/\s*\S+\s*/g) ?? []
  return Array.from({ length: Math.ceil(words.length / 2) }, (_, i) =>
    words.slice(i * 2, i * 2 + 2).join(''),
  )
}

/** Stream `text` as `answer.delta` events the way the core does before its `final`. */
export async function* streamAnswer(
  ctx: Pick<ScriptContext, 'pause'>,
  text: string,
): AsyncGenerator<Extract<TurnEventPayload, { type: 'answer.delta' }>, void> {
  const all = pieces(text)
  for (const [index, piece] of all.entries()) {
    if (index > 0) await ctx.pause(DELTA_MS)
    yield index === 0
      ? { type: 'answer.delta', text: piece, reset: true }
      : { type: 'answer.delta', text: piece }
  }
}
