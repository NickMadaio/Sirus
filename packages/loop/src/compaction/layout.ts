import type { ChatMessage } from '@sirus/contracts'
import { parseBreadcrumb, type Breadcrumb } from './breadcrumb.js'

/** One turn: the user's message with the tool calls, results and answer that followed. */
export interface TurnGroup {
  readonly kind: 'turn'
  /** The turn's number in its session (1-based). */
  readonly number: number
  readonly messages: readonly ChatMessage[]
}

export interface BreadcrumbGroup {
  readonly kind: 'breadcrumb'
  readonly crumb: Breadcrumb
  readonly messages: readonly ChatMessage[]
}

export type Group = TurnGroup | BreadcrumbGroup

type Raw = { readonly kind: 'turn'; readonly messages: readonly ChatMessage[] } | BreadcrumbGroup

function splitRaw(history: readonly ChatMessage[]): readonly Raw[] {
  return history.reduce<readonly Raw[]>((groups, message) => {
    const crumb = parseBreadcrumb(message)
    if (crumb !== undefined) return [...groups, { kind: 'breadcrumb', crumb, messages: [message] }]
    const last = groups[groups.length - 1]
    if (message.role !== 'user' && last?.kind === 'turn') {
      return [...groups.slice(0, -1), { kind: 'turn', messages: [...last.messages, message] }]
    }
    return [...groups, { kind: 'turn', messages: [message] }]
  }, [])
}

/**
 * Split a chat into turns and breadcrumbs. A turn always starts at a user message, so a tool
 * call and its result are never in different groups. Turns after the last breadcrumb are
 * numbered back from `lastTurn` (the last turn the history holds); a turn before a breadcrumb
 * is the kept first turn, which the breadcrumb's own range names.
 */
export function layoutHistory(history: readonly ChatMessage[], lastTurn: number): readonly Group[] {
  const raw = splitRaw(history)
  const lastCrumb = raw.findLastIndex((group) => group.kind === 'breadcrumb')
  const after = raw.slice(lastCrumb + 1).filter((group) => group.kind === 'turn').length
  let next = Math.max(1, lastTurn - after + 1)
  return raw.map((group, index): Group => {
    if (group.kind === 'breadcrumb') return group
    if (index < lastCrumb) {
      const crumb = raw.slice(index + 1).find((g) => g.kind === 'breadcrumb')
      return { ...group, number: crumb?.crumb.from ?? 1 }
    }
    const number = next
    next += 1
    return { ...group, number }
  })
}
