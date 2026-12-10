import type {
  Ask,
  ChatMessage,
  ModelRef,
  PermissionMode,
  ToolRegistry,
  TurnDeps,
  TurnInput,
} from '@sirus/contracts'
import type { Attempt } from '@sirus/router'
import type { Assembly, ScopedTools } from './assemble.js'
import type { ConcreteSkill } from './config.js'
import type { StartTurnOptions } from './turn-types.js'
import type { TurnTarget } from './target.js'

/** Everything about a turn that does not depend on which model runs it. */
export interface AttemptSpec {
  readonly assembly: Assembly
  readonly turnId: string
  /** The chat this turn belongs to. */
  readonly sessionId?: string
  readonly projectId: string | undefined
  readonly cwd: string
  /** The policy gate and coding tools for this turn's project folder. */
  readonly scoped: ScopedTools
  readonly history: readonly ChatMessage[]
  /** The text the model reads. */
  readonly text: string
  /** The user's own words, when `text` is not them (a `/name` was taken off). */
  readonly shownText?: string | undefined
  /** The user skill the turn follows, for the `turn.started` event. */
  readonly userSkill?: string | undefined
  /** The chat's permission mode, for the `turn.started` event. */
  readonly permissionMode?: PermissionMode | undefined
  readonly skill: ConcreteSkill
  readonly callMode: StartTurnOptions['callMode']
  readonly systemPrompt: string | undefined
  readonly tools: ToolRegistry
  readonly ask: Ask
  readonly signal: AbortSignal
  readonly drain: TurnDeps['inbox']
}

/** The loop's input and dependencies for one run of the turn on one model. */
export function buildAttempt(spec: AttemptSpec, target: TurnTarget): Attempt {
  const { assembly } = spec
  const model: ModelRef = { provider: assembly.provider.id, name: target.info.name }
  const input: TurnInput = {
    turnId: spec.turnId,
    mode: spec.skill === 'chat' ? 'chat' : 'work',
    ...(spec.projectId === undefined ? {} : { projectId: spec.projectId }),
    cwd: spec.cwd,
    model,
    history: spec.history,
    text: spec.shownText ?? spec.text,
    ...(spec.shownText === undefined || spec.shownText === spec.text
      ? {}
      : { modelText: spec.text }),
    ...(spec.userSkill === undefined ? {} : { userSkill: spec.userSkill }),
    ...(spec.permissionMode === undefined ? {} : { permissionMode: spec.permissionMode }),
    ...(spec.systemPrompt === undefined ? {} : { systemPrompt: spec.systemPrompt }),
    options: {
      numCtx: target.numCtx,
      ...(target.keepAlive === undefined ? {} : { keepAlive: target.keepAlive }),
      ...(spec.callMode === undefined ? {} : { callMode: spec.callMode }),
    },
  }
  const deps: TurnDeps = {
    provider: assembly.provider,
    tools: spec.tools,
    profile: target.profile,
    trace: assembly.trace,
    clock: assembly.clock,
    idGen: assembly.idGen,
    ask: spec.ask,
    signal: spec.signal,
    policy: spec.scoped.policy,
    ...(spec.drain === undefined ? {} : { inbox: spec.drain }),
  }
  return { input, deps }
}
