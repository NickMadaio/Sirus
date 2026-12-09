// The server side of the `io.modelcontextprotocol/tasks` extension (spec 2026-07-28), written
// here because SDK 2.5.0 ships the extension hook but no server implementation (spike S4).
import {
  CLIENT_CAPABILITIES_META_KEY,
  inputRequired,
  type ServerContext,
  type ServerExtension,
} from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { AskRequest } from '@sirus/contracts'
import type { AnswerInput, TaskEngine, TaskSnapshot } from './task-engine.js'
import { RUN_TOOL, RunTaskArgsSchema, resolveMode, toStartInput } from './tools-task.js'
import { taskView, jsonText } from './views.js'

export const TASKS_EXT_ID = 'io.modelcontextprotocol/tasks'

const APPROVE_FIELD = z.object({ approve: z.boolean().meta({ title: 'Approve this item' }) })
const ANSWER_FIELD = z.object({ answer: z.string().meta({ title: 'Your answer' }) })
const QUESTION_KEY = 'answer'
const TTL_MS = 3_600_000
const POLL_MS = 250

/** Did this request's own envelope declare the tasks extension? (stdio has no session to ask.) */
export function clientDeclaresTasks(ctx: ServerContext): boolean {
  const caps = (ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[
    CLIENT_CAPABILITIES_META_KEY
  ] as { readonly extensions?: Record<string, unknown> } | undefined
  return caps?.extensions?.[TASKS_EXT_ID] !== undefined
}

const taskStatus = (snapshot: TaskSnapshot): string =>
  snapshot.state === 'interrupted' ? 'failed' : snapshot.state

function taskFields(snapshot: TaskSnapshot): Record<string, unknown> {
  const { record } = snapshot.entry
  return {
    taskId: record.taskId,
    status: taskStatus(snapshot),
    statusMessage: record.statusMessage ?? snapshot.state,
    createdAt: record.createdAt,
    lastUpdatedAt: record.updatedAt,
    ttlMs: TTL_MS,
    pollIntervalMs: POLL_MS,
  }
}

/** One input request per item, so a partial answer maps straight onto ORION's card. */
export function inputRequestsFor(pending: AskRequest): Record<string, unknown> {
  if (pending.kind === 'question') {
    return {
      [QUESTION_KEY]: inputRequired.elicit({
        message: pending.question.prompt,
        requestedSchema: ANSWER_FIELD,
      }),
    }
  }
  return Object.fromEntries(
    pending.request.items.map((item) => [
      item.id,
      inputRequired.elicit({ message: item.label, requestedSchema: APPROVE_FIELD }),
    ]),
  )
}

function detailed(snapshot: TaskSnapshot, floors: readonly string[]): Record<string, unknown> {
  const base = { resultType: 'complete', ...taskFields(snapshot) }
  const text = (value: unknown): object => ({ content: [{ type: 'text', text: jsonText(value) }] })
  switch (snapshot.state) {
    case 'completed':
      return { ...base, result: text(taskView(snapshot, floors)) }
    case 'failed':
    case 'interrupted':
      return { ...base, error: { code: -32603, message: jsonText(taskView(snapshot, floors)) } }
    case 'input_required':
      return snapshot.pending === undefined
        ? base
        : { ...base, inputRequests: inputRequestsFor(snapshot.pending) }
    default:
      return base
  }
}

type Responses = Readonly<Record<string, unknown>>

interface ElicitReply {
  readonly action?: string
  readonly content?: { readonly approve?: unknown; readonly answer?: unknown }
}

/** Items the client accepted with approve=true. Declined, cancelled or missing means denied. */
export function answerFromResponses(pending: AskRequest, responses: Responses): AnswerInput {
  if (pending.kind === 'question') {
    const reply = responses[QUESTION_KEY] as ElicitReply | undefined
    const answer = reply?.action === 'accept' ? reply.content?.answer : undefined
    const text = typeof answer === 'string' && answer !== '' ? answer : undefined
    const choice = pending.question.choices?.find((c) => c.id === text || c.label === text)
    return {
      askId: pending.question.id,
      ...(choice === undefined ? { text: text ?? 'no answer' } : { choice: choice.id }),
    }
  }
  const itemIds = pending.request.items
    .filter((item) => {
      const reply = responses[item.id] as ElicitReply | undefined
      return reply?.action === 'accept' && reply.content?.approve === true
    })
    .map((item) => item.id)
  return { askId: pending.request.id, decision: 'partial', itemIds }
}

export function tasksExtension(engine: TaskEngine, floors: readonly string[]): ServerExtension {
  const idParams = z.object({ taskId: z.string() })
  return {
    id: TASKS_EXT_ID,
    setup(ctx) {
      ctx.capability({})

      // A run call becomes a task only when this request's envelope declared the extension.
      ctx.use('tools/call', async (req, c, next) => {
        const params = req.params as { name?: string; arguments?: unknown } | undefined
        if (params?.name !== RUN_TOOL || !clientDeclaresTasks(c)) return next(req, c)
        const args = RunTaskArgsSchema.safeParse(params.arguments)
        if (!args.success || resolveMode(args.data.mode, true) !== 'tasks') return next(req, c)
        const started = await engine.start(toStartInput(args.data, 'tasks'))
        return { resultType: 'task', ...taskFields(started) }
      })

      ctx.setRequestHandler('tasks/get', { params: idParams }, async ({ taskId }) =>
        detailed(await engine.get(taskId), floors),
      )

      // The SDK lifts `inputResponses` out of params into the request context.
      ctx.setRequestHandler('tasks/update', { params: idParams }, async ({ taskId }, c) => {
        const { pending } = await engine.get(taskId)
        if (pending !== undefined) {
          const responses = (c.mcpReq.inputResponses ?? {}) as Responses
          await engine.answer(taskId, answerFromResponses(pending, responses))
        }
        return { resultType: 'complete' }
      })

      ctx.setRequestHandler('tasks/cancel', { params: idParams }, async ({ taskId }) => {
        await engine.cancel(taskId)
        return { resultType: 'complete' }
      })
    },
  }
}
