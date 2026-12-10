import { z } from 'zod'
import {
  CallModeSchema,
  type Ask,
  type AskRequest,
  type CallMode,
  type ModelRef,
  type TurnEvent,
  type TurnResult,
  type TurnState,
} from '@sirus/contracts'
import { SkillSchema, type ConcreteSkill } from './config.js'
import type { ProjectWithCount } from './project-store.js'
import type { SessionRecord } from './session-store.js'

/** What a surface says when it starts a turn. */
export const StartTurnOptionsSchema = z.strictObject({
  text: z.string().trim().min(1),
  model: z.string().min(1).optional(),
  numCtx: z.number().int().min(512).optional(),
  callMode: CallModeSchema.optional(),
  skill: SkillSchema.optional(),
  /**
   * A user skill (a folder with a SKILL.md) to follow this turn: its text goes into the system
   * prompt. The turn still routes through its mode. A leading `/skill-name` in `text` does the same.
   */
  userSkill: z.string().min(1).max(64).optional(),
  /**
   * Orchestrator mode. Off (the default): the chosen model runs the whole turn and no model is
   * called to route. On: the router picks the skill and the model per turn and offers `delegate`.
   */
  orchestrator: z.boolean().optional(),
  /** File names or paths attached to the request, for routing (an image goes to a vision model). */
  attachments: z.array(z.string().min(1)).max(32).optional(),
})

export type StartTurnOptions = z.input<typeof StartTurnOptionsSchema> & {
  /**
   * Answer approvals and questions in this process (the terminal does). Without it, the turn
   * waits for `core.answer`.
   */
  readonly ask?: Ask
  /** Aborting it cancels the turn, like `core.cancel`. */
  readonly signal?: AbortSignal
}

export interface StartedTurn {
  readonly turnId: string
  readonly sessionId: string
  readonly model: ModelRef
  readonly numCtx: number
  readonly callMode: CallMode
  readonly skill: ConcreteSkill
  /** Whether the router chose the model and `delegate` was offered. */
  readonly orchestrator: boolean
  /** How the skill and role were chosen, in words (also in the trace). */
  readonly routing: { readonly role: string; readonly reason: string; readonly source: string }
  /** False when the model has not been probed and a cautious default profile is in use. */
  readonly measured: boolean
  /** What the load guard wants the user told, such as "Loading m at 16384 tokens.". */
  readonly notice: string | undefined
  /**
   * Every event of the turn from `turn.started`, in order. The turn runs whether or not this is
   * read, and it can be iterated more than once.
   */
  readonly events: AsyncIterable<TurnEvent>
  /** Settles when the turn has ended and its session is saved. Never rejects. */
  readonly done: Promise<TurnResult | undefined>
}

/** A session as a list shows it: the saved record plus whether a turn is running. */
export interface SessionSummary extends Omit<SessionRecord, 'history'> {
  readonly state: TurnState | 'idle'
  /** The running turn, if any. */
  readonly activeTurnId?: string
}

export type CoreEvent =
  | { readonly type: 'turn'; readonly sessionId: string; readonly event: TurnEvent }
  | { readonly type: 'session'; readonly session: SessionSummary }
  | { readonly type: 'session.removed'; readonly sessionId: string }
  | { readonly type: 'project'; readonly project: ProjectWithCount }
  | { readonly type: 'project.removed'; readonly projectId: string }

export interface Health {
  readonly ok: boolean
  readonly runtime: {
    readonly kind: string
    readonly baseUrl: string
    readonly reachable: boolean
  }
}

export type { AskRequest }
