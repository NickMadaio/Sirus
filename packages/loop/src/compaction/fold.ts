import type { ChatMessage } from '@sirus/contracts'
import { layoutHistory, type Group } from './layout.js'

export interface FoldPlan {
  /** The session's first message as written; empty when it was already trimmed away. */
  readonly head: string
  /** Images attached to the first message; they ride along on the breadcrumb that holds it. */
  readonly headImages?: readonly string[]
  /** What gets summarized, oldest first: any earlier summary is part of it. */
  readonly middle: readonly ChatMessage[]
  /** The last `keepTurns` turns, kept word for word. */
  readonly keep: readonly ChatMessage[]
  readonly from: number
  readonly to: number
}

/**
 * Decide what to summarize. The first message and the last `keepTurns` turns stay; everything
 * between (and any earlier breadcrumb) is the middle. Groups are whole turns, so a tool call is
 * never separated from its result. `undefined` when no whole turn is left to fold.
 */
export function planFold(
  history: readonly ChatMessage[],
  lastTurn: number,
  keepTurns: number,
  nonce: string | undefined,
): FoldPlan | undefined {
  const groups = layoutHistory(history, lastTurn, nonce)
  const turns = groups.flatMap((group) => (group.kind === 'turn' ? [group] : []))
  const kept: ReadonlySet<Group> = new Set(turns.slice(-Math.max(1, keepTurns)))
  const first = groups[0]
  const anchor = first?.kind === 'turn' && !kept.has(first) ? first : undefined
  const folded = groups.filter((group) => group !== anchor && !kept.has(group))
  const foldedTurns = folded.flatMap((group) => (group.kind === 'turn' ? [group] : []))
  const lastFolded = foldedTurns[foldedTurns.length - 1]
  if (lastFolded === undefined) return undefined
  const crumb = first?.kind === 'breadcrumb' ? first.crumb : undefined
  const anchorHead = anchor?.messages[0]?.role === 'user' ? anchor.messages[0].content : undefined
  const earlier = crumb === undefined ? [] : [earlierSummary(crumb.from, crumb.to, crumb.summary)]
  const images = imagesOf(crumb === undefined ? anchor?.messages[0] : first?.messages[0])
  return {
    head: crumb?.head ?? anchorHead ?? '',
    ...(images === undefined || images.length === 0 ? {} : { headImages: images }),
    middle: [
      ...(anchor?.messages.slice(anchorHead === undefined ? 0 : 1) ?? []),
      ...earlier,
      ...folded.flatMap((group) => (group.kind === 'turn' ? group.messages : [])),
    ],
    keep: turns.filter((turn) => kept.has(turn)).flatMap((turn) => turn.messages),
    from: anchor?.number ?? crumb?.from ?? foldedTurns[0]?.number ?? lastFolded.number,
    to: lastFolded.number,
  }
}

function imagesOf(message: ChatMessage | undefined): readonly string[] | undefined {
  return message?.role === 'user' ? message.images : undefined
}

function earlierSummary(from: number, to: number, summary: string): ChatMessage {
  return { role: 'user', content: `[Summary of turns ${String(from)}–${String(to)}]\n${summary}` }
}
