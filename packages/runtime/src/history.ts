import type { ChatMessage, ToolCall, TurnEvent } from '@sirus/contracts'
import { parseBreadcrumb } from '@sirus/loop'

/** Roughly how many characters one token of context takes. */
const CHARS_PER_TOKEN = 4
/** The share of the context window that carried-over history may use. */
/** Share of the window the saved history may use when compaction is off. */
export const DEFAULT_HISTORY_SHARE = 0.5

/**
 * The most characters of earlier conversation to keep with a chat. With compaction on, the
 * limit is the whole window: compaction makes room at 70%, and this only drops what is left
 * when summarizing could not (the safety net).
 */
export function historyBudgetChars(numCtx: number, share: number = DEFAULT_HISTORY_SHARE): number {
  return Math.floor(numCtx * CHARS_PER_TOKEN * share)
}

/**
 * With compaction on, the saved history may take this share of the window less what is pinned,
 * counting a token as only this many characters, so the limit errs on the small side.
 */
export const SAVED_HISTORY_SHARE = 0.8
export const SAVED_CHARS_PER_TOKEN = 3

interface Step {
  readonly calls: readonly ToolCall[]
  readonly results: readonly ChatMessage[]
}

/** Group a turn's tool events by the step that made them, in order. */
function stepsOf(events: readonly TurnEvent[]): readonly Step[] {
  const groups = new Map<string, ToolCall[]>()
  for (const event of events) {
    if (event.type !== 'tool.call') continue
    const key = event.stepId ?? event.callId
    const call: ToolCall = { id: event.callId, name: event.name, arguments: event.args }
    groups.set(key, [...(groups.get(key) ?? []), call])
  }
  return [...groups.values()].map((calls) => ({
    calls,
    results: calls.flatMap((call): readonly ChatMessage[] => {
      const result = events.find((e) => e.type === 'tool.result' && e.callId === call.id)
      if (result?.type !== 'tool.result') return []
      return [{ role: 'tool', content: result.summary, toolCallId: call.id, name: call.name }]
    }),
  }))
}

/**
 * The messages one finished turn adds to the history: the question, each
 * step's tool calls with their results (as the card summaries, which hold no
 * secrets), then the answer. Without the tool messages a follow-up turn would
 * not know what was done.
 */
export function exchangeMessages(
  text: string,
  events: readonly TurnEvent[],
  answer: string,
): readonly ChatMessage[] {
  const tools = stepsOf(events).flatMap((step): readonly ChatMessage[] => [
    { role: 'assistant', content: '', toolCalls: [...step.calls] },
    ...step.results,
  ])
  const reply: readonly ChatMessage[] =
    answer === '' ? [] : [{ role: 'assistant', content: answer }]
  return [{ role: 'user', content: text }, ...tools, ...reply]
}

function sizeOf(message: ChatMessage): number {
  const calls = message.role === 'assistant' ? JSON.stringify(message.toolCalls ?? []).length : 0
  return message.content.length + calls
}

/** Split into exchanges: each starts at a user message that follows a non-user one. */
function exchangesOf(
  history: readonly ChatMessage[],
  isCrumb: (message: ChatMessage) => boolean,
): readonly (readonly ChatMessage[])[] {
  return history.reduce<readonly (readonly ChatMessage[])[]>((groups, message, index) => {
    const before = history[index - 1]
    const startsNew =
      message.role === 'user' && (before?.role !== 'user' || isCrumb(message) || isCrumb(before))
    if (groups.length === 0 || startsNew) return [...groups, [message]]
    const last = groups[groups.length - 1] ?? []
    return [...groups.slice(0, -1), [...last, message]]
  }, [])
}

export interface TrimOptions {
  /**
   * With compaction on: the session's breadcrumb nonce. The first message and the breadcrumb are
   * never dropped (only the rest of their exchange is), so the summary and its pointer survive.
   */
  readonly nonce: string | undefined
}

/**
 * Keep the history within `maxChars`, dropping the oldest whole exchanges (a
 * question with its tool calls and answer). The newest exchange always stays.
 */
export function trimHistory(
  history: readonly ChatMessage[],
  maxChars: number,
  pin?: TrimOptions,
): readonly ChatMessage[] {
  const isCrumb = (message: ChatMessage): boolean =>
    pin !== undefined && parseBreadcrumb(message, pin.nonce) !== undefined
  const first = history[0]
  const pinned: ReadonlySet<ChatMessage> =
    pin === undefined || first?.role !== 'user'
      ? new Set(history.filter(isCrumb))
      : new Set([first, ...history.filter(isCrumb)])
  const total = (list: readonly (readonly ChatMessage[])[]): number =>
    list.flat().reduce((sum, message) => sum + sizeOf(message), 0)
  let kept = exchangesOf(history, isCrumb)
  for (let i = 0; i < kept.length - 1 && total(kept) > maxChars; i += 1) {
    kept = kept.map((group, index) => (index === i ? group.filter((m) => pinned.has(m)) : group))
  }
  return kept.flat()
}
