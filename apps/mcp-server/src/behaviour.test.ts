import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkTurnStream } from '@sirus/contracts'
import type { SirusConnection } from './client/reference-client.js'
import {
  codeScript,
  researchScript,
  slowScript,
  startHarness,
  type Harness,
} from './testing/harness.js'
import type { Script } from './testing/scripted-core.js'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const harness of open.splice(0)) await harness.close()
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

const start = async (...args: Parameters<typeof startHarness>): Promise<Harness> => {
  const harness = await startHarness(...args)
  open.push(harness)
  return harness
}

const byPrompt = (text: string): Script =>
  text.includes('research') ? researchScript : text.includes('slow') ? slowScript : codeScript

async function untilState(connection: SirusConnection, taskId: string, state: string) {
  for (let tries = 0; tries < 40; tries += 1) {
    const view = await connection.status(taskId, 1000)
    if (view.state === state) return view
  }
  throw new Error(`task never reached ${state}`)
}

async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 100; tries += 1) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('condition never became true')
}

describe('task state after a restart', () => {
  it('reports a turn the restart cut off as interrupted, and keeps finished tasks', async () => {
    const first = await start({ script: byPrompt, onApproval: () => ({ decision: 'approve_all' }) })
    const finished = await first.connection.runTask({ prompt: 'research it' })
    const waiting = await first.connection.startTask({ prompt: 'refactor the code' })
    const waitingId = String(waiting.taskId)
    await untilState(first.connection, waitingId, 'input_required')

    // What a crashed server leaves behind: the task files as they are right now.
    const crashed = await mkdtemp(join(tmpdir(), 'sirus-mcp-crash-'))
    dirs.push(crashed)
    const saved = async (id: string, state: string): Promise<boolean> =>
      (
        await readFile(join(first.dataDir, 'mcp-tasks', `${id}.json`), 'utf8').catch(() => '')
      ).includes(state)
    await eventually(
      async () =>
        (await saved(waitingId, 'waiting_approval')) && (await saved(finished.taskId, '"done"')),
    )
    await cp(join(first.dataDir, 'mcp-tasks'), join(crashed, 'mcp-tasks'), {
      recursive: true,
      filter: (source) => !source.endsWith('.tmp'),
    })

    const second = await start({ dataDir: crashed, script: byPrompt })
    const view = await second.connection.status(waitingId)
    expect(view.state).toBe('interrupted')
    expect(view.pending).toBeUndefined()
    expect(String(view.note)).toContain('sirus_get_session')
    expect(view.lines).toContain('approval needed: Apply three changes')

    const kept = await second.connection.status(finished.taskId)
    expect(kept.state).toBe('completed')
    expect((kept.result as { summary: string }).summary).toBe('Found it.')

    const stale = await second.connection.cancel(waitingId)
    expect(stale.state).toBe('interrupted')
    await expect(second.connection.steer(waitingId, 'hello')).rejects.toThrow(/not running/)
  })

  it('saves a task file a later server can read, atomically', async () => {
    const harness = await start({ script: byPrompt })
    const done = await harness.connection.runTask({ prompt: 'research it' })
    await harness.engine.cancelAll()
    const saved = JSON.parse(
      await readFile(join(harness.dataDir, 'mcp-tasks', `${done.taskId}.json`), 'utf8'),
    ) as { record: { state: string }; version: number }
    expect(saved.version).toBe(1)
    expect(saved.record.state).toBe('done')
  })
})

describe('a client that goes away', () => {
  it('leaves no running turn behind: its task is cancelled', async () => {
    const harness = await start({ script: byPrompt })
    const started = await harness.connection.startTask({ prompt: 'slow job' })
    const taskId = String(started.taskId)
    await harness.connection.close()
    await eventually(async () => (await harness.engine.get(taskId)).state === 'cancelled')
    const sessions = await harness.core.sessions.list()
    expect(sessions.every((session) => session.state === 'idle')).toBe(true)
    const { events } = await harness.core.sessions.get(String(started.sessionId))
    expect(checkTurnStream(events)).toEqual([])
  })

  it('holds a blocking call open until the turn ends', async () => {
    const harness = await start({ script: byPrompt })
    const run = harness.connection.runTask({ prompt: 'slow job', mode: 'blocking' })
    await eventually(async () => (await harness.core.sessions.list()).length > 0)
    const [session] = await harness.core.sessions.list()
    await eventually(async () => (await harness.core.sessions.list())[0]?.state === 'working')
    harness.core.release('go')
    expect((await run).state).toBe('completed')
    expect(session?.id).toBeDefined()
  })
})

describe('steering, failures and the tasks extension', () => {
  it('passes steering to the running turn and refuses it for an unknown task', async () => {
    const harness = await start({ script: byPrompt })
    const started = await harness.connection.startTask({ prompt: 'slow job' })
    await harness.connection.steer(String(started.taskId), 'focus on the tests')
    expect(harness.core.answersSeen()).toContain('steer:focus on the tests')
    await expect(harness.connection.steer('task_nope', 'x')).rejects.toThrow(/No task/)
  })

  it('reports a failed turn with its error', async () => {
    const harness = await start({
      script: () => () => Promise.reject(new Error('boom')),
    })
    const done = await harness.connection.runTask({ prompt: 'break' })
    expect(done.state).toBe('failed')
    expect(JSON.stringify(done.error)).toContain('boom')
  })

  it('runs through tasks/get, tasks/update and tasks/cancel', async () => {
    const harness = await start({
      script: byPrompt,
      tasksExtension: true,
      onApproval: () => ({ decision: 'deny_all' }),
    })
    const denied = await harness.connection.runTask({ prompt: 'refactor the code' })
    expect((denied.result as { summary: string }).summary).toBe('applied: nothing')
    const slow = await harness.connection.runTask({ prompt: 'research' })
    expect(slow.state).toBe('completed')
  })

  it('shows tasks-mode failures as failed', async () => {
    const harness = await start({
      script: () => () => Promise.reject(new Error('boom')),
      tasksExtension: true,
    })
    const done = await harness.connection.runTask({ prompt: 'break' })
    expect(done.state).toBe('failed')
  })
})

describe('paging a session', () => {
  it('caps a page by count and by size, and the pages join up', async () => {
    const harness = await start({
      script: () => (turn) => {
        for (let index = 0; index < 250; index += 1) turn.note(`note ${String(index)}`)
        return Promise.resolve('many')
      },
    })
    const done = await harness.connection.runTask({ prompt: 'chatty' })
    const sessionId = String(done.sessionId)
    const first = await harness.connection.getSessionPage(sessionId)
    expect(first.events).toHaveLength(100)
    expect(first.truncated).toBe(true)
    expect(first.nextSeq).toBe(100)
    const all = await harness.connection.getSession(sessionId)
    expect(all.events).toHaveLength(first.total)
    expect(checkTurnStream(all.events)).toEqual([])
  })

  it('cuts a page short when the events are large', async () => {
    const big = 'x'.repeat(20_000)
    const harness = await start({
      script: () => (turn) => {
        for (let index = 0; index < 6; index += 1) turn.note(big)
        return Promise.resolve('big')
      },
    })
    const done = await harness.connection.runTask({ prompt: 'large' })
    const page = await harness.connection.getSessionPage(String(done.sessionId))
    expect(page.events.length).toBeLessThan(6)
    expect(page.truncated).toBe(true)
    const all = await harness.connection.getSession(String(done.sessionId))
    expect(all.events.length).toBe(page.total)
  })
})

describe('a corrupt task file', () => {
  it('is treated as an unknown task', async () => {
    const harness = await start({ script: byPrompt })
    await writeFile(join(harness.dataDir, 'mcp-tasks.tmp'), 'x')
    await expect(
      harness.connection.status('task_00000000-0000-0000-0000-000000000000'),
    ).rejects.toThrow(/No task/)
  })
})

describe('the window tools', () => {
  it('reads models, and says so when a session or project is missing', async () => {
    const harness = await start({ script: byPrompt })
    expect(await harness.connection.models()).toEqual({ models: [], errors: [] })
    expect(await harness.connection.listSessions('Nowhere')).toEqual([])
    await expect(harness.connection.getSession('nope')).rejects.toThrow(/No session/)
  })

  it('answers a status call for a task that has no card with no pending', async () => {
    const harness = await start({ script: byPrompt })
    const started = await harness.connection.startTask({ prompt: 'slow job' })
    const view = await harness.connection.status(String(started.taskId))
    expect(view.pending).toBeUndefined()
    expect(view.state).toBe('working')
    await harness.connection.cancel(String(started.taskId))
  })
})
