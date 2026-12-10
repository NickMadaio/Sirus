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
import { finish, targetFor, type DelegationSpec } from './delegation.js'
import { promptForSkill } from './skills.js'
import { modePrompt } from './turn-mode.js'

const MAX_REQUEST_CHARS = 2_000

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
    asksAfterUntrusted: true,
    async run(input, ctx) {
      const { assembly } = spec
      let computerTools: readonly ToolDefinition[]
      try {
        computerTools = await assembly.kit.computer.prepare(spec.ask, {
          paymentsOnly: spec.permissionMode === 'auto',
        })
      } catch (error) {
        return toolError('unsupported', `Computer use could not start: ${String(error)}`)
      }
      const target = await targetFor(spec, 'standard')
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
      const events = assembly.runTurn(turn, {
        provider: assembly.provider,
        tools: createToolRegistry(computerTools),
        profile: target.profile,
        trace: assembly.trace,
        clock: assembly.clock,
        idGen: assembly.idGen,
        ask: spec.ask,
        signal: ctx.signal,
        policy: spec.scoped.policy,
      })
      const outcome = await finish(events).finally(() => {
        assembly.provenance.end(turnId)
      })
      return outcome.state === 'done'
        ? toolOk(`Computer use result (${model.name}):\n${outcome.summary}`, { untrusted: true })
        : toolError('tool_failed', `Computer use did not finish: ${outcome.summary}`, {
            untrusted: true,
          })
    },
  })
}
