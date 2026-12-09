import type { ChatMessage } from '@sirus/contracts'

export interface Breadcrumb {
  readonly sessionId: string
  /** The first and last turn the summary covers (1-based, as numbered in the session). */
  readonly from: number
  readonly to: number
  readonly summary: string
}

/** The name of the tool that reads archived turns back. */
export const SESSION_LOOKUP_TOOL = 'session_lookup'

const HEADER =
  /^\[Earlier conversation \(turns (\d+)[–-](\d+)\) summarized below\. Full text: session (\S+), turns \d+[–-]\d+; [^\]]*\]\n([\s\S]*)$/

/**
 * The one message that stands in for a summarized stretch of the chat. It is a user-role
 * message so every chat template accepts it in the middle of a conversation.
 */
export function breadcrumbMessage(crumb: Breadcrumb): ChatMessage {
  const range = `${String(crumb.from)}–${String(crumb.to)}`
  const header =
    `[Earlier conversation (turns ${range}) summarized below. ` +
    `Full text: session ${crumb.sessionId}, turns ${range}; ` +
    `use ${SESSION_LOOKUP_TOOL} to read the exact words when the summary lacks a detail.]`
  return { role: 'user', content: `${header}\n${crumb.summary}` }
}

/** The breadcrumb a message holds, or `undefined` for any other message. */
export function parseBreadcrumb(message: ChatMessage): Breadcrumb | undefined {
  if (message.role !== 'user') return undefined
  const match = HEADER.exec(message.content)
  const [, from, to, sessionId, summary] = match ?? []
  if (from === undefined || to === undefined || sessionId === undefined || summary === undefined) {
    return undefined
  }
  return { sessionId, from: Number(from), to: Number(to), summary }
}
