import { afterEach, describe, expect, it } from 'vitest'
import { USAGE, describeCard, flag, parseReply, runCommand } from './client/commands.js'
import { connectSirus } from './client/reference-client.js'
import { InMemoryTransport } from '@modelcontextprotocol/client'
import { silentLogger } from './logger.js'
import { runMcpServer, type RunningMcp } from './run.js'
import { createScriptedCore } from './testing/scripted-core.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dirs: string[] = []
const stops: RunningMcp[] = []
afterEach(async () => {
  for (const running of stops.splice(0)) await running.stop()
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

describe('runMcpServer', () => {
  it('serves a core over a transport, and stops cleanly', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sirus-mcp-run-'))
    dirs.push(dir)
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    let closed = false
    const core = createScriptedCore()
    const running = await runMcpServer({
      dataDir: dir,
      floors: ['spend'],
      env: {},
      version: '1.2.3',
      logger: silentLogger,
      core,
      transport: serverSide,
      onClosed: () => {
        closed = true
      },
    })
    stops.push(running)
    const connection = await connectSirus({
      transport: clientSide,
      onApproval: () => ({ decision: 'deny_all' }),
    })
    const done = await connection.runTask({ prompt: 'hello there' })
    expect(done.state).toBe('completed')
    await connection.close()
    await running.stop()
    stops.pop()
    expect(core.closed()).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(closed).toBe(true)
  })
})

describe('the command-line client', () => {
  const connection = {
    runTask: (input: unknown) =>
      Promise.resolve({ taskId: 't', state: 'completed', result: input, view: {} }),
    listProjects: () => Promise.resolve([{ id: 'Inbox' }]),
    listSessions: (id?: string) => Promise.resolve([{ id: id ?? 'all' }]),
    getSession: (id: string) => Promise.resolve({ session: { id }, events: [] }),
    models: () => Promise.resolve({ models: [] }),
  } as unknown as Parameters<typeof runCommand>[0]

  const run = async (...argv: string[]) => {
    const lines: string[] = []
    const usage: string[] = []
    const code = await runCommand(
      connection,
      argv,
      (t) => lines.push(t),
      (t) => usage.push(t),
    )
    return { code, text: lines.join('\n'), usage: usage.join('') }
  }

  it('runs a task with its options', async () => {
    const { code, text } = await run(
      'run',
      'say',
      'hi',
      '--skill',
      'chat',
      '--num-ctx',
      '16384',
      '--mode',
      'poll',
      '--model',
      'm',
      '--project',
      'p',
    )
    expect(code).toBe(0)
    expect(JSON.parse(text)).toMatchObject({
      state: 'completed',
      result: {
        prompt: 'say hi',
        skill: 'chat',
        numCtx: 16384,
        mode: 'poll',
        model: 'm',
        projectId: 'p',
      },
    })
  })

  it('lists and opens things, and explains itself', async () => {
    expect((await run('projects')).text).toContain('Inbox')
    expect((await run('sessions', 'Work')).text).toContain('Work')
    expect((await run('session', 's1')).text).toContain('s1')
    expect((await run('models')).text).toContain('models')
    expect((await run('help')).code).toBe(2)
    expect((await run('help')).usage).toBe(USAGE)
    await expect(run('run')).rejects.toThrow(/needs a prompt/)
    await expect(run('session')).rejects.toThrow(/needs an id/)
  })

  it('reads typed replies', () => {
    const card = { kind: 'approval' as const, items: [{ id: 'a', label: 'A' }], title: 'T' }
    expect(parseReply(card, 'a')).toEqual({ decision: 'approve_all' })
    expect(parseReply(card, 'n')).toEqual({ decision: 'deny_all' })
    expect(parseReply(card, ' a1, b2 ')).toEqual({ itemIds: ['a1', 'b2'] })
    const question = {
      kind: 'question' as const,
      items: [],
      prompt: 'Which?',
      choices: [{ id: 'x', label: 'X' }],
    }
    expect(parseReply(question, 'x')).toEqual({ choice: 'x' })
    expect(parseReply(question, 'free')).toEqual({ text: 'free' })
    expect(describeCard(card)).toBe('T\n  [a] A')
    expect(describeCard(question)).toBe('Which?\n')
    expect(flag(['--a', '1'], '--a')).toBe('1')
    expect(flag([], '--a')).toBeUndefined()
  })
})
