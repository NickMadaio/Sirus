import { z } from 'zod'
import { CallModeSchema, type CallMode } from './call-mode.js'
import { ChatMessageSchema } from './chat-message.js'
import { ModelRefSchema } from './model-info.js'
import type { ModelProfile } from './model-profile.js'
import { MIN_AGENT_NUM_CTX, TIER_DEFAULTS } from './model-tier.js'
import { PermissionModeSchema } from './permission.js'
import { IdSchema, type Contract } from './primitives.js'

/** Guard thresholds every loop applies. */
export const LOOP_LIMITS = Object.freeze({
  /** Questions and approval cards per turn before the loop assumes and carries on. */
  askBudget: 3,
  /** An identical call (same tool, same normalised args) is warned about on this try... */
  identicalCallWarnAt: 2,
  /** ...and stopped on this one. */
  identicalCallStopAt: 3,
  /** Retries for a call that fails validation before dropping a mode or escalating. */
  validationRetries: 2,
})

export const DEFAULT_ASK_BUDGET = LOOP_LIMITS.askBudget

/** Per-turn overrides. Anything left out comes from the profile (see resolveTurnOptions). */
export const TurnOptionsSchema = z.strictObject({
  callMode: CallModeSchema.optional(),
  stepCap: z.number().int().positive().optional(),
  askBudget: z.number().int().nonnegative().optional(),
  numCtx: z.number().int().positive().optional(),
  /** Seconds the runtime keeps the model loaded after each request: -1 forever. Never 0. */
  keepAlive: z.number().int().positive().or(z.literal(-1)).optional(),
})

export type TurnOptions = Contract<typeof TurnOptionsSchema>

/** Everything one turn starts from. */
export const TurnInputSchema = z.strictObject({
  turnId: IdSchema,
  /** Set for a delegated sub-turn. */
  parentId: IdSchema.optional(),
  mode: z.enum(['chat', 'work']),
  projectId: IdSchema.optional(),
  /** Working folder for tools. */
  cwd: z.string().min(1),
  model: ModelRefSchema,
  /** Earlier messages in the session, oldest first. Does not include `text`. */
  history: z.array(ChatMessageSchema),
  /** The user's new message, as they wrote it: what the event log and the history keep. */
  text: z.string().min(1),
  /** What the model reads instead of `text` (a `/name` taken off, say). Absent: `text`. */
  modelText: z.string().min(1).optional(),
  /** The user skill this turn follows. Only reported in `turn.started`; its text is in the prompt. */
  userSkill: z.string().min(1).max(64).optional(),
  /** How much the turn asks first. Only reported in `turn.started`; the policy gate enforces it. */
  permissionMode: PermissionModeSchema.optional(),
  /** Extra instructions for this turn (a skill's guidance), added after the mode's own prompt. */
  systemPrompt: z.string().min(1).optional(),
  options: TurnOptionsSchema.optional(),
})

export type TurnInput = Contract<typeof TurnInputSchema>

export interface ResolvedTurnOptions {
  readonly callMode: CallMode
  readonly stepCap: number
  readonly askBudget: number
  readonly numCtx: number
  /** Left out when the caller did not say, so the runtime default applies. */
  readonly keepAlive?: number
}

/** Fill every option: explicit override, else the profile, else the tier default. */
export function resolveTurnOptions(input: TurnInput, profile: ModelProfile): ResolvedTurnOptions {
  const options = input.options ?? {}
  return Object.freeze({
    callMode: options.callMode ?? profile.callMode,
    stepCap: options.stepCap ?? TIER_DEFAULTS[profile.tier].stepCap,
    askBudget: options.askBudget ?? DEFAULT_ASK_BUDGET,
    numCtx: options.numCtx ?? Math.max(profile.recommendedNumCtx, MIN_AGENT_NUM_CTX),
    ...(options.keepAlive === undefined ? {} : { keepAlive: options.keepAlive }),
  })
}
