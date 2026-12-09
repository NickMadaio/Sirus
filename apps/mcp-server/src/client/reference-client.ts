// A reference MCP client for SIRUS. ORION's work-mode process starts from this file: it spawns
// the server over stdio, asks for the 2026-07-28 protocol explicitly (the SDK default is the
// legacy one), runs tasks, shows progress, answers approvals through a callback, and reads
// SIRUS's projects and sessions. It never calls `ping`: that method is gone in 2026-07-28.
import { fileURLToPath } from 'node:url'
import { Client, type ClientExtension, type Transport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

export const PROTOCOL_VERSION = '2026-07-28'
const TASKS_EXT_ID = 'io.modelcontextprotocol/tasks'
const CALL_TIMEOUT_MS = 600_000

const tasksExtension: ClientExtension = {
  id: TASKS_EXT_ID,
  setup(ctx) {
    ctx.capability({})
    ctx.acceptResultType('tools/call', 'task')
  },
}

import {
  clean,
  createLineTracker,
  followViaStatus,
  outcomeOf,
  runViaTasks,
  type Session,
} from './follow.js'
import type { ConnectOptions, Obj, SessionPage, SirusConnection, TaskInput } from './types.js'

export * from './types.js'

function textOf(result: { content?: unknown; isError?: boolean | undefined }): string {
  const first = (result.content as readonly { type?: string; text?: string }[] | undefined)?.[0]
  const text = first?.type === 'text' ? (first.text ?? '') : ''
  if (result.isError === true) throw new Error(text === '' ? 'SIRUS reported an error' : text)
  return text
}

const parseObject = (text: string): Obj => JSON.parse(text) as Obj

function buildTransport(options: ConnectOptions): Transport {
  if (options.transport !== undefined) return options.transport
  const entry = fileURLToPath(new URL('../bin.js', import.meta.url))
  return new StdioClientTransport({
    command: options.command ?? process.execPath,
    args: [...(options.args ?? [entry])],
    ...(options.env === undefined
      ? {}
      : { env: { ...process.env, ...options.env } as Record<string, string> }),
    stderr: 'inherit',
  })
}

/** Start (or attach to) SIRUS and return the calls ORION's work mode needs. */
export async function connectSirus(options: ConnectOptions): Promise<SirusConnection> {
  const client = new Client(
    { name: 'sirus-reference-client', version: '0.0.0' },
    {
      ...(options.tasksExtension === true ? { extensions: [tasksExtension] } : {}),
      versionNegotiation: { mode: { pin: PROTOCOL_VERSION } },
    },
  )
  await client.connect(buildTransport(options))
  const progress = options.onProgress ?? ((): void => undefined)
  const session: Session = {
    client,
    call: (name, args, onLine) => callTool(client, name, args, onLine),
    onApproval: options.onApproval,
    progress,
    lines: createLineTracker(),
  }
  return connectionFor(session, options.tasksExtension === true)
}

async function callTool(
  client: Client,
  name: string,
  args: object,
  onLine?: (line: string) => void,
): Promise<Obj> {
  const result = await client.callTool(
    { name, arguments: clean(args) },
    {
      timeout: CALL_TIMEOUT_MS,
      ...(onLine === undefined
        ? {}
        : {
            resetTimeoutOnProgress: true as const,
            onprogress: (p: { message?: string | undefined }) => {
              if (p.message !== undefined) onLine(p.message)
            },
          }),
    },
  )
  return parseObject(textOf(result))
}

function connectionFor(session: Session, tasksDeclared: boolean): SirusConnection {
  const { call } = session
  const getSessionPage = async (sessionId: string, sinceSeq?: number): Promise<SessionPage> =>
    (await call('sirus_get_session', { sessionId, sinceSeq })) as unknown as SessionPage
  return {
    async runTask(input: TaskInput) {
      const mode = input.mode ?? (tasksDeclared ? 'tasks' : 'blocking')
      if (mode === 'tasks') return runViaTasks(session, input)
      const first = await call(
        'sirus_run_task',
        { ...input, mode },
        mode === 'blocking' ? session.progress : undefined,
      )
      if (mode === 'blocking') session.lines.mark(first)
      return outcomeOf(await followViaStatus(session, first))
    },
    startTask: (input) => call('sirus_run_task', { ...input, mode: 'poll' }),
    status: (taskId, waitMs) => call('sirus_task_status', { taskId, waitMs }),
    cancel: (taskId) => call('sirus_task_cancel', { taskId }),
    steer: async (taskId, text) => {
      await call('sirus_steer', { taskId, text })
    },
    listProjects: async () => (await call('sirus_list_projects', {})).projects as readonly Obj[],
    listSessions: async (projectId) =>
      (await call('sirus_list_sessions', { projectId })).sessions as readonly Obj[],
    getSessionPage,
    async getSession(sessionId) {
      let page = await getSessionPage(sessionId)
      let events = [...page.events]
      while (page.truncated) {
        page = await getSessionPage(sessionId, page.nextSeq)
        events = [...events, ...page.events]
      }
      return { session: page.session, events }
    },
    models: () => call('sirus_models', {}),
    close: () => session.client.close(),
  }
}
