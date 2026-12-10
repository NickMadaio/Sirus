import { z } from 'zod'
import {
  TIER_DEFAULTS,
  createToolRegistry,
  defineTool,
  toolError,
  toolOk,
  type Ask,
  type ModelRef,
  type ToolDefinition,
  type TurnInput,
} from '@sirus/contracts'
import { DEFAULT_PERMISSION_MODE, type PermissionMode } from '@sirus/contracts'
import type { Assembly, ScopedTools } from './assemble.js'
import { ACCESSIBILITY_MISSING_MESSAGE, whileAsking } from '@sirus/computer'
import { logged, report } from './computer-action-log.js'
import { NO_COMPUTER_MODEL, NO_COMPUTER_MODEL_MESSAGE, computerModelFor } from './computer-model.js'
import { finish, targetNamed, type DelegationSpec } from './delegation.js'
import { promptForSkill } from './skills.js'
import { modePrompt } from './turn-mode.js'

const MAX_REQUEST_CHARS = 2_000
/** Time spent working: the user's time on cards inside it is not counted. */
const HAND_OFF_TIMEOUT_MS = 5 * 60_000

export const UseComputerInputSchema = z.strictObject({
  /** What the user wants done in the app, in their words, with the app named. */
  request: z.string().trim().min(1).max(MAX_REQUEST_CHARS),
})

export type UseComputerInput = z.infer<typeof UseComputerInputSchema>

export interface UseComputerSpec extends Pick<
  DelegationSpec,
  'view' | 'roles' | 'targetInput' | 'parentTarget' | 'parent'
> {
  readonly assembly: Assembly
  /** The turn's gate (its permission mode and project folder): the sub-turn runs under it. */
  readonly scoped: Pick<ScopedTools, 'policy'>
  /** The turn's permission mode: in auto only payments ask, as in a computer turn. */
  readonly permissionMode: PermissionMode | undefined
  /** The turn's own ask, drawing cards on the turn's stream: app and sensitive-action cards. */
  readonly ask: Ask
  /** A line for the user in the turn's stream (a progress note). */
  readonly note: (text: string) => void
  /** The chat this runs in: the user's approval for an app lasts for this chat only. */
  readonly sessionId?: string
  /** The hand-off's time limit, for tests. Default: five minutes of actual work. */
  readonly timeoutMs?: number
}

const DESCRIPTION =
  "Do something inside an app on the user's Mac (click, type, change a setting, open or " +
  "operate an app) by handing it to SIRUS's computer-use mode. Pass what the user wants done, " +
  'naming the app. It asks the user before it uses an app, and returns what it did.'

/**
 * The hand-off from chat or research to the computer skill: the request runs as its own capped
 * turn with the computer tools and the computer prompt. App grants, the sensitive-action checks
 * and the permission mode apply exactly as in a computer turn, and its cards go to the user
 * through the turn's own ask.
 */
export function createUseComputerTool(
  spec: UseComputerSpec,
): ToolDefinition<UseComputerInput, string> {
  return defineTool<UseComputerInput, string>({
    name: 'use_computer',
    description: DESCRIPTION,
    inputSchema: UseComputerInputSchema,
    tier: 'auto',
    sideEffects: 'local',
    // Several model steps; time the user spends on a card is paused, not counted.
    timeoutMs: spec.timeoutMs ?? HAND_OFF_TIMEOUT_MS,
    asksAfterUntrusted: true,
    async run(input, ctx) {
      const { assembly } = spec
      const blocked = await missingPermission(spec, ctx.signal)
      if (blocked !== undefined) {
        spec.note(blocked)
        return toolError('policy_denied', blocked)
      }
      const target = await computerTarget(spec)
      if (target === undefined) {
        spec.note(NO_COMPUTER_MODEL_MESSAGE)
        return toolError('unsupported', NO_COMPUTER_MODEL_MESSAGE)
      }
      // A card in the sub-turn also stops this hand-off's own clock, not just the inner tool's.
      const ask: Ask = (request, signal) => whileAsking(ctx, () => spec.ask(request, signal))
      let computerTools: readonly ToolDefinition[]
      try {
        computerTools = await assembly.kit.computer.prepare(ask, {
          permissionMode: spec.permissionMode ?? DEFAULT_PERMISSION_MODE,
          ...(spec.sessionId === undefined ? {} : { sessionId: spec.sessionId }),
        })
      } catch (error) {
        return toolError('unsupported', `Computer use could not start: ${String(error)}`)
      }
      const turnId = assembly.idGen.next('turn')
      const model: ModelRef = { provider: assembly.provider.id, name: target.info.name }
      const turn: TurnInput = {
        turnId,
        parentId: spec.parent.turnId,
        mode: 'work',
        cwd: spec.parent.cwd,
        model,
        history: [],
        text: input.request,
        systemPrompt: [
          promptForSkill('computer'),
          ...modePrompt(spec.permissionMode ?? DEFAULT_PERMISSION_MODE),
        ]
          .filter((part): part is string => part !== undefined)
          .join('\n'),
        options: {
          numCtx: target.numCtx,
          stepCap: TIER_DEFAULTS[target.profile.tier].stepCap,
          ...(target.keepAlive === undefined ? {} : { keepAlive: target.keepAlive }),
        },
      }
      // The user's own words are the only source of addresses the sub-turn may follow.
      assembly.provenance.begin(turnId, spec.parent.text)
      const run = logged(
        assembly.runTurn(turn, {
          provider: assembly.provider,
          tools: createToolRegistry(computerTools),
          profile: target.profile,
          trace: assembly.trace,
          clock: assembly.clock,
          idGen: assembly.idGen,
          ask,
          signal: ctx.signal,
          policy: spec.scoped.policy,
        }),
      )
      const outcome = await finish(run.events).finally(() => {
        assembly.provenance.end(turnId)
      })
      if (outcome.state !== 'done') {
        const text = report(outcome.summary, input.request, run.records())
        return toolError('tool_failed', `Computer use did not finish. ${text.text}`, {
          untrusted: true,
        })
      }
      const done = report(outcome.summary, input.request, run.records())
      const text = `${done.text}\n(Computer use ran on ${model.name}.)`
      return done.ok
        ? toolOk(text, { untrusted: true })
        : toolError('tool_failed', text, { untrusted: true })
    },
  })
}

/** The message to show when macOS has not given the helper Accessibility, else undefined. */
async function missingPermission(
  spec: UseComputerSpec,
  signal: AbortSignal,
): Promise<string | undefined> {
  const found = await spec.assembly.kit.computer.permissions(signal).catch(() => undefined)
  // A check that could not be made says nothing: the first tool call finds out.
  return found?.status === 'checked' && !found.accessibility
    ? ACCESSIBILITY_MISSING_MESSAGE
    : undefined
}

/** The model the sub-agent runs on, or undefined when no loaded one is strong enough. */
async function computerTarget(spec: UseComputerSpec) {
  const parent = spec.parentTarget()
  const name = computerModelFor({
    parent: parent.info,
    parentProfile: parent.profile,
    view: spec.view,
  })
  return name === NO_COMPUTER_MODEL ? undefined : targetNamed(spec, name)
}
