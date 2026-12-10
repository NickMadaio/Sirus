import {
  SirusError,
  createToolRegistry,
  type Ask,
  type ModelRef,
  type ToolDefinition,
  type TurnEvent,
  type TurnInput,
} from '@sirus/contracts'
import {
  DELEGATE_STEP_CAP,
  createDelegateTool,
  pickModel,
  type DelegateDeps,
  type PreparedSubTask,
  type SubTaskOutcome,
  type SubTaskRequest,
  type SubtaskBus,
} from '@sirus/router'
import type { Assembly, ScopedTools } from './assemble.js'
import type { ToolKit } from './skills.js'
import { resolveTarget, type TargetInput, type TurnTarget } from './target.js'
import type { ModelView } from './routing.js'

/** What a sub-agent may use: tools that change nothing, plus the clock and the web. */
export function subAgentTools(kit: ToolKit): readonly ToolDefinition[] {
  const readOnly = kit.coding.filter((tool) => tool.sideEffects === 'none' && tool.tier === 'auto')
  return [kit.getTime, ...readOnly, ...kit.web]
}

export interface DelegationSpec {
  readonly assembly: Assembly
  /** The gate and coding tools of the delegating turn's project folder. */
  readonly scoped: ScopedTools
  readonly bus: SubtaskBus
  readonly targetInput: TargetInput
  readonly view: ModelView | undefined
  readonly roles: Parameters<typeof pickModel>[0]['settingsRoles']
  /** The turn that is delegating. */
  readonly parent: Pick<TurnInput, 'turnId' | 'cwd' | 'text'>
  /** The target the turn runs on now; it changes if the user accepts another model. */
  readonly parentTarget: () => TurnTarget
}

/** A sub-agent cannot ask the user anything: an ask that arrives is refused. */
const refuseAsk: Ask = () =>
  Promise.reject(new SirusError('policy_denied', 'A sub-agent cannot ask the user.'))

const STATE_OF = { answered: 'done', cancelled: 'cancelled' } as const

/** A loaded model for the role, else the parent's own model. Never loads one. */
export async function targetFor(
  spec: Pick<DelegationSpec, 'view' | 'roles' | 'targetInput' | 'parentTarget'>,
  role: SubTaskRequest['role'],
): Promise<TurnTarget> {
  const { view } = spec
  const parentTarget = spec.parentTarget()
  if (role === undefined || view === undefined) return parentTarget
  const pick = pickModel({
    role,
    roster: view.roster,
    loaded: view.loaded,
    profiles: view.profiles,
    ...(spec.roles === undefined ? {} : { settingsRoles: spec.roles }),
  })
  if (pick === undefined || !pick.isLoaded || pick.name === parentTarget.info.name) {
    return parentTarget
  }
  return resolveTarget({
    ...spec.targetInput,
    model: pick.name,
    allowLoad: false,
    numCtx: undefined,
  }).catch(() => parentTarget)
}

/** A loaded model by name, or undefined when it cannot be set up without loading anything. */
export async function targetNamed(
  spec: Pick<DelegationSpec, 'targetInput' | 'parentTarget'>,
  name: string,
): Promise<TurnTarget | undefined> {
  const parentTarget = spec.parentTarget()
  if (parentTarget.info.name === name) return parentTarget
  return resolveTarget({
    ...spec.targetInput,
    model: name,
    allowLoad: false,
    numCtx: undefined,
  }).catch(() => undefined)
}

export async function finish(events: AsyncIterable<TurnEvent>): Promise<SubTaskOutcome> {
  for await (const event of events) {
    if (event.type !== 'final') continue
    const { ending, summary } = event.result
    const state = ending === 'answered' || ending === 'cancelled' ? STATE_OF[ending] : 'failed'
    return { state, summary }
  }
  return { state: 'failed', summary: 'The sub-agent ended without a result.' }
}

/** A sub-turn on its own model with a fresh context, read-only tools and a step cap of eight. */
function prepared(spec: DelegationSpec, request: SubTaskRequest, target: TurnTarget) {
  const { assembly, parent } = spec
  const turnId = assembly.idGen.next('turn')
  const model: ModelRef = { provider: assembly.provider.id, name: target.info.name }
  const input: TurnInput = {
    turnId,
    parentId: parent.turnId,
    mode: 'work',
    cwd: parent.cwd,
    model,
    history: [],
    text: request.task,
    systemPrompt: request.brief,
    options: {
      numCtx: target.numCtx,
      stepCap: Math.min(request.stepCap, DELEGATE_STEP_CAP),
      askBudget: 0,
      ...(target.keepAlive === undefined ? {} : { keepAlive: target.keepAlive }),
    },
  }
  const tools = createToolRegistry(subAgentTools({ ...assembly.kit, coding: spec.scoped.coding }))
  const run = (signal: AbortSignal): Promise<SubTaskOutcome> => {
    // The user's own words are the only source of addresses a sub-agent may follow.
    assembly.provenance.begin(turnId, parent.text)
    const events = assembly.runTurn(input, {
      provider: assembly.provider,
      tools,
      profile: target.profile,
      trace: assembly.trace,
      clock: assembly.clock,
      idGen: assembly.idGen,
      ask: refuseAsk,
      signal,
      policy: spec.scoped.policy,
    })
    return finish(events).finally(() => {
      assembly.provenance.end(turnId)
    })
  }
  return { model, run } satisfies PreparedSubTask
}

/** The `delegate` tool for a turn in orchestrator mode (depth 0: the sub-agent has none). */
export function createDelegation(spec: DelegationSpec): ToolDefinition {
  const deps: DelegateDeps = {
    depth: 0,
    bus: spec.bus,
    idGen: spec.assembly.idGen,
    parentRequest: spec.parent.text,
    prepare: async (request) => prepared(spec, request, await targetFor(spec, request.role)),
  }
  return createDelegateTool(deps)
}
