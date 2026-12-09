// How the reference client follows one task to its end, in each of the three modes.
import { z } from 'zod'
import type { Client } from '@modelcontextprotocol/client'
import type {
  ApprovalHandler,
  CardAnswer,
  CardItem,
  Obj,
  PendingCard,
  TaskInput,
  TaskOutcome,
} from './types.js'

const STATUS_WAIT_MS = 5000
const LOOSE = z.looseObject({})

/** What the follow functions need from the connection. */
export interface Session {
  readonly client: Client
  readonly call: (name: string, args: object, onLine?: (line: string) => void) => Promise<Obj>
  readonly onApproval: ApprovalHandler
  readonly progress: (line: string) => void
  readonly lines: LineTracker
}

/** Which progress lines of each task have been shown already. */
export interface LineTracker {
  mark(view: Obj): void
  showNew(view: Obj, show: (line: string) => void): void
}

export function createLineTracker(): LineTracker {
  let shown: ReadonlyMap<string, number> = new Map()
  const mark = (view: Obj): void => {
    shown = new Map([...shown, [String(view.taskId), Number(view.lineTotal ?? 0)]])
  }
  return {
    mark,
    showNew(view, show) {
      const total = Number(view.lineTotal ?? 0)
      const lines = (view.lines as readonly string[] | undefined) ?? []
      const seen = shown.get(String(view.taskId)) ?? 0
      const fresh = Math.min(lines.length, Math.max(0, total - seen))
      for (const line of lines.slice(lines.length - fresh)) show(line)
      mark(view)
    },
  }
}

export const isDone = (state: unknown): boolean =>
  state === 'completed' || state === 'failed' || state === 'cancelled' || state === 'interrupted'

export const clean = (input: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))

function cardFrom(pending: Obj): PendingCard {
  return {
    kind: pending.kind === 'question' ? 'question' : 'approval',
    askId: String(pending.askId),
    ...(typeof pending.title === 'string' ? { title: pending.title } : {}),
    ...(typeof pending.summary === 'string' ? { summary: pending.summary } : {}),
    ...(typeof pending.prompt === 'string' ? { prompt: pending.prompt } : {}),
    items: (pending.items as readonly CardItem[] | undefined) ?? [],
    ...(pending.choices === undefined
      ? {}
      : { choices: pending.choices as PendingCard['choices'] }),
  }
}

/** Put the card to the callback and send its answer, following one "is that right?" round. */
async function answerPending(session: Session, view: Obj): Promise<void> {
  const card = cardFrom(view.pending as Obj)
  const answer = await session.onApproval(card)
  const reply = await session.call('sirus_answer', {
    taskId: view.taskId,
    askId: card.askId,
    ...answer,
  })
  const result = reply.answer as Obj
  if (result.accepted === true || result.reason !== 'confirm') return
  const confirmation = result.confirmation as {
    askId: string
    question: { prompt: string; choices?: PendingCard['choices'] }
  }
  const question: PendingCard = {
    kind: 'question',
    askId: confirmation.askId,
    prompt: confirmation.question.prompt,
    items: [],
    ...(confirmation.question.choices === undefined
      ? {}
      : { choices: confirmation.question.choices }),
  }
  const second = await session.onApproval(question)
  await session.call('sirus_answer', {
    taskId: view.taskId,
    askId: confirmation.askId,
    ...second,
  })
}

/** Follow a blocking or poll task with long-polled status calls until it ends. */
export async function followViaStatus(session: Session, first: Obj): Promise<Obj> {
  let view = first
  for (;;) {
    session.lines.showNew(view, session.progress)
    if (isDone(view.state)) return view
    if (view.state === 'input_required' && view.pending !== undefined) {
      await answerPending(session, view)
    }
    view = await session.call('sirus_task_status', {
      taskId: view.taskId,
      waitMs: STATUS_WAIT_MS,
    })
  }
}

export const outcomeOf = (view: Obj): TaskOutcome => ({
  taskId: String(view.taskId),
  state: String(view.state),
  ...(typeof view.sessionId === 'string' ? { sessionId: view.sessionId } : {}),
  ...(view.result === undefined ? {} : { result: view.result }),
  ...(view.error === undefined ? {} : { error: view.error }),
  view,
})

function approvedIds(answer: CardAnswer, all: readonly string[]): ReadonlySet<string> {
  if ('itemIds' in answer) return new Set(answer.itemIds)
  if ('decision' in answer && answer.decision === 'approve_all') return new Set(all)
  return new Set()
}

async function answerViaTasks(session: Session, taskId: string, task: Obj): Promise<void> {
  const requests = (task.inputRequests ?? {}) as Record<string, { params?: { message?: string } }>
  const items = Object.entries(requests).map(([id, request]) => ({
    id,
    label: request.params?.message ?? id,
  }))
  const answer = await session.onApproval({ kind: 'approval', items })
  const approved = approvedIds(
    answer,
    items.map((item) => item.id),
  )
  const inputResponses = Object.fromEntries(
    items.map((item) => [
      item.id,
      { action: 'accept', content: { approve: approved.has(item.id) } },
    ]),
  )
  await session.client.request(
    { method: 'tasks/update', params: { taskId, inputResponses } },
    LOOSE,
  )
}

function tasksOutcome(taskId: string, task: Obj): TaskOutcome {
  const content = (task.result as { content?: { text?: string }[] } | undefined)?.content
  const text = content?.[0]?.text ?? ''
  const view = text === '' ? {} : (JSON.parse(text) as Obj)
  const state = typeof view.state === 'string' ? view.state : String(task.status)
  return outcomeOf({
    ...view,
    taskId,
    state,
    ...(task.error === undefined ? {} : { error: task.error }),
  })
}

/** Run through the tasks extension: `tasks/get` polls (progress is `statusMessage`). */
export async function runViaTasks(session: Session, input: TaskInput): Promise<TaskOutcome> {
  const created = (await session.client.request(
    {
      method: 'tools/call',
      params: { name: 'sirus_run_task', arguments: clean({ ...input, mode: 'tasks' }) },
    },
    LOOSE,
  )) as Obj
  const taskId = String(created.taskId)
  let last = ''
  for (;;) {
    const task = (await session.client.request(
      { method: 'tasks/get', params: { taskId } },
      LOOSE,
    )) as Obj
    if (typeof task.statusMessage === 'string' && task.statusMessage !== last) {
      last = task.statusMessage
      session.progress(last)
    }
    if (task.status === 'input_required') await answerViaTasks(session, taskId, task)
    if (isDone(task.status)) return tasksOutcome(taskId, task)
    await new Promise((resolve) => setTimeout(resolve, Number(task.pollIntervalMs ?? 250)))
  }
}
