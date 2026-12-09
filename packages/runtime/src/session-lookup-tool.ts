import { z } from 'zod'
import {
  defineTool,
  toolError,
  toolOk,
  type ToolDefinition,
  type TurnEvent,
} from '@sirus/contracts'
import { SESSION_LOOKUP_TOOL } from '@sirus/loop'
import type { SessionStore } from './session-store.js'

/** The most turns one call returns, and the most characters of text. */
export const MAX_LOOKUP_TURNS = 8
export const MAX_LOOKUP_CHARS = 12_000

const LookupInput = z.strictObject({
  from: z.number().int().min(1).describe('The first turn to read (1 is the first message).'),
  to: z.number().int().min(1).optional().describe('The last turn to read; default: just `from`.'),
})

/** One turn as plain text: the question, each tool call with its result line, the answer. */
function renderTurn(number: number, events: readonly TurnEvent[]): string {
  const lines = events.flatMap((event): readonly string[] => {
    if (event.type === 'turn.started') return [`User: ${event.text}`]
    if (event.type === 'tool.call') return [`Tool: ${event.label} (${event.name})`]
    if (event.type === 'tool.result') return [`  -> ${event.status}: ${event.summary}`]
    if (event.type === 'final') return [`Answer: ${event.result.summary}`]
    return []
  })
  return [`--- Turn ${String(number)} ---`, ...lines].join('\n')
}

function limited(text: string): string {
  if (text.length <= MAX_LOOKUP_CHARS) return text
  return `${text.slice(0, MAX_LOOKUP_CHARS)}\n[cut: ask for fewer turns to read the rest]`
}

export interface SessionLookupDeps {
  readonly store: SessionStore
  /** The session this tool reads: it can read no other. */
  readonly sessionId: string
}

/**
 * Reads archived turns of the current session back from its log, word for word, for when a
 * summary lacks a detail. Read-only and scoped to one session.
 */
export function createSessionLookupTool(deps: SessionLookupDeps): ToolDefinition {
  return defineTool({
    name: SESSION_LOOKUP_TOOL,
    description:
      'Read earlier turns of this conversation as logged: the question, each tool call with its result line, and the answer (turn numbers are in the summary note). ' +
      `At most ${String(MAX_LOOKUP_TURNS)} turns per call.`,
    inputSchema: LookupInput,
    tier: 'auto',
    sideEffects: 'none',
    run: async (input) => {
      const to = input.to ?? input.from
      if (to < input.from || to - input.from >= MAX_LOOKUP_TURNS) {
        return toolError('validation', `Ask for 1 to ${String(MAX_LOOKUP_TURNS)} turns in order.`)
      }
      const { session, events } = await deps.store.get(deps.sessionId)
      const mine = events.filter((event) => event.parentId === undefined)
      const numbers = Array.from({ length: to - input.from + 1 }, (_, i) => input.from + i)
      const found = numbers.flatMap((number) => {
        const turnId = session.turnIds[number - 1]
        return turnId === undefined
          ? []
          : [
              renderTurn(
                number,
                mine.filter((event) => event.turnId === turnId),
              ),
            ]
      })
      if (found.length === 0) {
        return toolError(
          'validation',
          `This conversation has ${String(session.turnIds.length)} turns.`,
        )
      }
      // The log holds web pages and file text the model once read, so it stays untrusted.
      return toolOk(limited(found.join('\n\n')), { untrusted: true })
    },
  })
}
