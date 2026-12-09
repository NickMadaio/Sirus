import { z } from 'zod'
import {
  defineTool,
  toolError,
  toolOk,
  type IdGen,
  type ModelRef,
  type ToolDefinition,
  type TurnEventPayload,
} from '@sirus/contracts'
import { ModelRoleSchema, type ModelRole } from './types.js'

/** A sub-task can run one level down and no further. */
export const MAX_DELEGATE_DEPTH = 1
/** Steps a sub-task may take. */
export const DELEGATE_STEP_CAP = 8

const MAX_TASK_CHARS = 2_000
const MAX_TITLE_CHARS = 80
const MAX_PARENT_CHARS = 400

export const DelegateInputSchema = z.strictObject({
  /** What the sub-agent should do, with everything it needs: it sees nothing else. */
  task: z.string().trim().min(1).max(MAX_TASK_CHARS),
  /** The kind of model to use; left out, the sub-agent picks a loaded one. */
  role: ModelRoleSchema.optional(),
})

export type DelegateInput = z.infer<typeof DelegateInputSchema>

/** What a sub-agent is asked to do: a fresh context holding only this brief. */
export interface SubTaskRequest {
  readonly task: string
  readonly role: ModelRole | undefined
  readonly brief: string
  readonly stepCap: number
}

export interface SubTaskOutcome {
  readonly state: 'done' | 'failed' | 'cancelled'
  readonly summary: string
}

/** A sub-agent ready to run: its model is known, so `subtask.started` can name it. */
export interface PreparedSubTask {
  readonly model: ModelRef
  run(signal: AbortSignal): Promise<SubTaskOutcome>
}

/** Where `delegate` puts its `subtask.*` events, for the turn's stream to pick up in order. */
export interface SubtaskBus {
  push(event: TurnEventPayload): void
  /** Take the queued events, leaving none. */
  drain(): readonly TurnEventPayload[]
}

export function createSubtaskBus(): SubtaskBus {
  let queued: readonly TurnEventPayload[] = []
  return {
    push(event) {
      queued = [...queued, event]
    },
    drain() {
      const taken = queued
      queued = []
      return taken
    },
  }
}

/** The condensed brief: the user's overall request in a line or two, then the task. */
export function buildBrief(parentRequest: string, task: string): string {
  const overall = parentRequest.trim().replace(/\s+/g, ' ').slice(0, MAX_PARENT_CHARS)
  return [
    'You are a sub-agent. You can read and search but not change anything. Be brief.',
    `The user's overall request: ${overall}`,
    `Your task: ${task}`,
    'Reply with the result only: what you found, in a few lines.',
  ].join('\n')
}

export interface DelegateDeps {
  /** How deep this turn already is: 0 for the main turn, so `delegate` is refused at 1. */
  readonly depth: number
  readonly bus: SubtaskBus
  readonly idGen: IdGen
  /** The user's request, condensed into the brief. */
  readonly parentRequest: string
  prepare(request: SubTaskRequest): Promise<PreparedSubTask>
}

const DESCRIPTION =
  'Hand a self-contained, read-only task (look something up, read files, summarize) to a ' +
  'sub-agent and get back its result. It sees only the task you write.'

/**
 * The `delegate` tool, offered only in orchestrator mode. The sub-agent runs a capped turn with
 * read-only tools and the web; its result comes back as untrusted tool output. At depth 1 or
 * more it refuses, so a sub-agent can never delegate again.
 */
export function createDelegateTool(deps: DelegateDeps): ToolDefinition<DelegateInput, string> {
  return defineTool<DelegateInput, string>({
    name: 'delegate',
    description: DESCRIPTION,
    inputSchema: DelegateInputSchema,
    tier: 'auto',
    sideEffects: 'none',
    async run(input, ctx) {
      if (deps.depth >= MAX_DELEGATE_DEPTH) {
        return toolError('policy_denied', 'A sub-agent cannot delegate to another sub-agent.')
      }
      const brief = buildBrief(deps.parentRequest, input.task)
      const request = { task: input.task, role: input.role, brief, stepCap: DELEGATE_STEP_CAP }
      const subtaskId = deps.idGen.next('subtask')
      let prepared: PreparedSubTask
      try {
        prepared = await deps.prepare(request)
      } catch (error) {
        return toolError('tool_failed', `No sub-agent could start: ${String(error)}`)
      }
      const title = input.task.slice(0, MAX_TITLE_CHARS)
      deps.bus.push({ type: 'subtask.started', subtaskId, title, model: prepared.model })
      const outcome = await prepared
        .run(ctx.signal)
        .catch((error: unknown): SubTaskOutcome => ({ state: 'failed', summary: String(error) }))
      deps.bus.push({
        type: 'subtask.finished',
        subtaskId,
        state: outcome.state,
        summary: outcome.summary,
      })
      return outcome.state === 'done'
        ? toolOk(`Sub-agent result (${prepared.model.name}):\n${outcome.summary}`, {
            untrusted: true,
          })
        : toolError('tool_failed', `The sub-agent did not finish: ${outcome.summary}`, {
            untrusted: true,
          })
    },
  })
}
