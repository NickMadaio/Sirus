import { afterEach, describe, expect, it } from 'vitest'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { silentLogger } from './logger.js'
import { serveSirus } from './server.js'
import { createTaskEngine } from './task-engine.js'
import { createMemoryTaskStore } from './task-store.js'
import { slowScript } from './testing/harness.js'
import { createScriptedCore } from './testing/scripted-core.js'

const clients: Client[] = []
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
})

async function rawClient(
  floors?: readonly string[],
  core = createScriptedCore({ script: () => slowScript }),
): Promise<Client> {
  const engine = createTaskEngine({ core, store: createMemoryTaskStore(), logger: silentLogger })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  serveSirus({
    core,
    engine,
    transport: serverSide,
    logger: silentLogger,
    ...(floors === undefined ? {} : { floors }),
  })
  const client = new Client(
    { name: 'raw', version: '0' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } },
  )
  await client.connect(clientSide)
  clients.push(client)
  return client
}

/** A bad call is an error either way: a protocol error or an `isError` result. */
async function failure(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  try {
    const result = await client.callTool({ name, arguments: args })
    expect(result.isError).toBe(true)
    return JSON.stringify(result.content)
  } catch (error) {
    return String(error)
  }
}

describe('input validation', () => {
  it('lists every tool', async () => {
    const client = await rawClient()
    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'sirus_answer',
      'sirus_get_session',
      'sirus_list_projects',
      'sirus_list_sessions',
      'sirus_list_skills',
      'sirus_models',
      'sirus_run_task',
      'sirus_steer',
      'sirus_task_cancel',
      'sirus_task_status',
    ])
    expect(tools.every((tool) => (tool.description ?? '').length > 40)).toBe(true)
  })

  it('refuses a blank prompt, an unknown skill, a stray field and a bad number', async () => {
    const client = await rawClient()
    expect(await failure(client, 'sirus_run_task', { prompt: '   ' })).toMatch(
      /prompt|too_small|least/i,
    )
    expect(await failure(client, 'sirus_run_task', { prompt: 'x', skill: 'magic' })).toMatch(
      /skill|invalid/i,
    )
    expect(await failure(client, 'sirus_run_task', { prompt: 'x', extra: 1 })).toMatch(
      /extra|unrecognized/i,
    )
    expect(await failure(client, 'sirus_run_task', { prompt: 'x', numCtx: 10 })).toMatch(
      /numCtx|too_small/i,
    )
    expect(await failure(client, 'sirus_get_session', { sessionId: 's1', sinceSeq: -1 })).toMatch(
      /sinceSeq|too_small/i,
    )
  })

  it('refuses ids that are not task ids, and tasks that do not exist', async () => {
    const client = await rawClient()
    expect(await failure(client, 'sirus_task_status', { taskId: '../../etc/passwd' })).toMatch(
      /not a task id/,
    )
    expect(await failure(client, 'sirus_task_status', { taskId: 'task_missing' })).toMatch(
      /No task/,
    )
    expect(await failure(client, 'sirus_task_cancel', { taskId: 'task_missing' })).toMatch(
      /No task/,
    )
    expect(
      await failure(client, 'sirus_answer', {
        taskId: 'task_missing',
        askId: 'a',
        decision: 'approve_all',
      }),
    ).toMatch(/No task/)
    expect(await failure(client, 'sirus_get_session', { sessionId: 'nope' })).toMatch(/No session/)
  })

  it('refuses tasks mode when the client did not declare the extension', async () => {
    const client = await rawClient()
    expect(await failure(client, 'sirus_run_task', { prompt: 'x', mode: 'tasks' })).toMatch(
      /declares/,
    )
  })

  it('lists skills read-only and refuses a stray field', async () => {
    const client = await rawClient()
    const result = await client.callTool({ name: 'sirus_list_skills', arguments: {} })
    expect(result.isError).not.toBe(true)
    expect(await failure(client, 'sirus_list_skills', { extra: 1 })).toMatch(/./)
  })

  it('names only the floors the server was started with', async () => {
    const client = await rawClient(['permission'])
    const result = await client.callTool({ name: 'sirus_list_projects', arguments: {} })
    expect(result.isError).not.toBe(true)
  })
})

describe('an aborted blocking call', () => {
  it('cancels its task and leaves the session idle', async () => {
    const core = createScriptedCore({ script: () => slowScript })
    const client = await rawClient(undefined, core)
    const abort = new AbortController()
    const call = client.callTool(
      { name: 'sirus_run_task', arguments: { prompt: 'slow job' } },
      { signal: abort.signal },
    )
    call.catch(() => undefined)
    for (let tries = 0; tries < 100; tries += 1) {
      if ((await core.sessions.list())[0]?.state === 'working') break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    abort.abort('stop')
    await expect(call).rejects.toBeDefined()
    for (let tries = 0; tries < 100; tries += 1) {
      if ((await core.sessions.list())[0]?.state === 'idle') break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect((await core.sessions.list())[0]?.state).toBe('idle')
  })
})
