import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkTurnStream,
  type Ask,
  type ToolCall,
  type TurnEvent,
  type TurnInput,
} from '@sirus/contracts'
import { assemble } from './assemble.js'
import { createFakeHelper, type FakeHelper } from './testing/fake-helper.js'
import { call, collect, createTestCore, finalOf, say, waitFor } from './testing/harness.js'

const MAC = { platform: 'darwin', homeDir: '/Users/tester' } as const

interface Options {
  readonly script: Parameters<typeof createTestCore>[0]['script']
  readonly enabled?: boolean
  readonly platform?: NodeJS.Platform
  readonly helperFound?: boolean
}

async function setup(options: Options) {
  const helper = createFakeHelper()
  const spawned: FakeHelper[] = []
  const t = await createTestCore({
    script: options.script,
    config: { computer: { enabled: options.enabled ?? true } },
    deps: {
      os: { ...MAC, platform: options.platform ?? MAC.platform },
      computerHelper: {
        exists: () => options.helperFound ?? true,
        trust: () => Promise.resolve({ ok: true }),
        connect: () => {
          spawned.push(helper)
          return helper
        },
        sleep: () => Promise.resolve(),
      },
    },
  })
  const session = await t.core.sessions.create()
  return { t, helper, spawned, session }
}

function approvalOf(ask: unknown) {
  const request = ask as {
    kind: string
    request: { id: string; title: string; items: { id: string }[] }
  }
  if (request.kind !== 'approval') throw new Error('not an approval')
  return request.request
}

const results = (events: readonly TurnEvent[]) =>
  events.flatMap((e) => (e.type === 'tool.result' ? [e] : []))

describe('computer use in the core', () => {
  it('shows the app card through the normal channel, then reads once it is approved', async () => {
    const { t, helper, spawned, session } = await setup({
      script: [call('c1', 'computer_snapshot', {}), say('Looked at Mail.')],
    })
    const turn = await t.core.startTurn(session.id, { text: 'look at it', skill: 'computer' })
    expect(turn.skill).toBe('computer')
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const card = approvalOf(t.core.pendingAsk(turn.turnId))
    expect(card.title).toBe("Allow SIRUS to use 'Mail'?")
    expect(card.items.map((i) => i.id)).toEqual(['read', 'act'])
    await t.core.answer(turn.turnId, {
      kind: 'approval',
      askId: card.id,
      decision: 'partial',
      itemIds: ['read'],
      scope: 'once',
    })
    const events = await collect(turn.events)
    expect(finalOf(events).summary).toBe('Looked at Mail.')
    expect(results(events).map((e) => e.status)).toEqual(['ok'])
    expect(helper.methods()).toContain('snapshot')
    expect(spawned).toHaveLength(1)
    const types = events.map((e) => e.type)
    expect(types).toContain('approval.request')
    expect(types).toContain('approval.verdict')
    expect(events.map((e) => e.seq)).toEqual(events.map((_, index) => index))
    expect(checkTurnStream(events)).toEqual([])
    await t.core.close()
    expect(helper.closeCalls()).toBe(1)
  })

  it('remembers an "always" grant in the data folder and does not ask again', async () => {
    const { t, session } = await setup({
      script: [
        call('c1', 'computer_snapshot', {}),
        say('One.'),
        call('c2', 'computer_snapshot', {}),
        say('Two.'),
      ],
    })
    const first = await t.core.startTurn(session.id, { text: 'look', skill: 'computer' })
    await waitFor(() => t.core.pendingAsk(first.turnId) !== undefined)
    const card = approvalOf(t.core.pendingAsk(first.turnId))
    await t.core.answer(first.turnId, {
      kind: 'approval',
      askId: card.id,
      decision: 'partial',
      itemIds: ['read'],
      scope: 'always',
    })
    await collect(first.events)
    const saved = JSON.parse(await readFile(join(t.dataDir, 'computer-grants.json'), 'utf8')) as {
      grants: unknown
    }
    expect(saved.grants).toEqual([
      { bundleId: 'com.apple.mail', name: 'Mail', duration: 'always', scope: 'read' },
    ])
    const second = await t.core.startTurn(session.id, { text: 'look again', skill: 'computer' })
    const events = await collect(second.events)
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(results(events).map((e) => e.status)).toEqual(['ok'])
  })

  it('refuses the tool when the card is denied', async () => {
    const { t, session } = await setup({
      script: [call('c1', 'computer_snapshot', {}), say('Could not.')],
    })
    const turn = await t.core.startTurn(session.id, { text: 'look', skill: 'computer' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const card = approvalOf(t.core.pendingAsk(turn.turnId))
    await t.core.answer(turn.turnId, { kind: 'approval', askId: card.id, decision: 'deny_all' })
    const events = await collect(turn.events)
    expect(results(events)[0]).toMatchObject({ status: 'error', error: { code: 'policy_denied' } })
  })

  it('reports a missing helper as a tool error instead of crashing', async () => {
    const { t, spawned, session } = await setup({
      script: [call('c1', 'computer_snapshot', {}), say('No helper.')],
      helperFound: false,
    })
    const turn = await t.core.startTurn(session.id, { text: 'look', skill: 'computer' })
    const events = await collect(turn.events)
    expect(results(events)[0]?.status).toBe('error')
    expect(results(events)[0]?.error?.message).toContain('helpers/mac/scripts/bundle.sh')
    expect(spawned).toHaveLength(0)
  })

  it('starts no helper for a turn that does not use the computer', async () => {
    const { t, spawned, session } = await setup({ script: [say('hi')] })
    await collect((await t.core.startTurn(session.id, { text: 'hello' })).events)
    await t.core.close()
    expect(spawned).toHaveLength(0)
  })
})

describe('when the computer skill is not available', () => {
  it('explains that it is off, and starts nothing', async () => {
    const { t, spawned, session } = await setup({ script: [say('x')], enabled: false })
    const error = await t.core
      .startTurn(session.id, { text: 'look', skill: 'computer' })
      .catch((e: unknown) => e)
    expect(error).toMatchObject({ code: 'unsupported' })
    expect((error as Error).message).toContain('Settings')
    expect(spawned).toHaveLength(0)
  })

  it('explains that it is macOS only', async () => {
    const { t, session } = await setup({ script: [say('x')], platform: 'win32' })
    await expect(t.core.startTurn(session.id, { text: 'look', skill: 'computer' })).rejects.toThrow(
      'only available on macOS',
    )
  })

  it('does not route a request there on its own, but does when it is on', async () => {
    const off = await setup({ script: [say('x')], enabled: false })
    const text = 'open Safari and find the weather'
    const offTurn = await off.t.core.startTurn(off.session.id, { text })
    expect(offTurn.skill).not.toBe('computer')
    await collect(offTurn.events)
    const on = await setup({ script: [say('x')] })
    const onTurn = await on.t.core.startTurn(on.session.id, { text })
    expect(onTurn.skill).toBe('computer')
    on.t.core.cancel(onTurn.turnId)
    await collect(onTurn.events).catch(() => undefined)
  })
})

describe('a router model that names the computer skill when it cannot run', () => {
  it('is overruled by the table', async () => {
    const reply = '{"skill":"computer","role":"standard","confidence":0.95}'
    const t = await createTestCore({
      script: [say(reply), say('ok')],
      config: { computer: { enabled: false } },
      deps: { os: MAC },
    })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, {
      text: 'Explain the idea of opportunity cost in simple words',
      orchestrator: true,
    })
    expect(turn.skill).not.toBe('computer')
    await collect(turn.events)
    expect(t.provider.requests()).toHaveLength(2)
  })
})

describe('the policy gate and the computer tools', () => {
  it('uses the tools own tier, so the computer package is the only one that asks', async () => {
    const assembly = assemble(
      {
        runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
        dataDir: '/Users/tester/Library/Application Support/SIRUS',
        workspaceRoots: ['/Users/tester/SIRUS Workspace'],
        ddgs: false,
        search: {},
        keepAliveSeconds: 1800,
        allowColdLoad: false,
        computer: { enabled: true },
      },
      { env: { HOME: '/Users/tester' }, realpath: (p) => p, os: MAC },
    )
    const never: Ask = () => Promise.reject(new Error('not asked here'))
    const tools = await assembly.kit.computer.prepare(never)
    const decide = (name: string, args: Record<string, unknown>) => {
      const tool = tools.find((t) => t.spec.name === name)
      if (tool === undefined) throw new Error(`no tool ${name}`)
      return assembly.policy.decide({ id: 'c', name, arguments: args } satisfies ToolCall, tool, {
        turnId: 't',
        cwd: '/Users/tester/SIRUS Workspace',
      } as unknown as TurnInput)
    }
    expect((await decide('computer_snapshot', {})).action).toBe('run')
    expect((await decide('computer_click', { n: 1 })).action).toBe('run')
    expect((await decide('computer_open_url', { url: 'https://example.com' })).action).toBe('ask')
  })
})

describe('safety around cards and the end of a turn', () => {
  it('a cancelled turn closes its card, stays a valid stream, and a lingering tool adds nothing', async () => {
    const helper = createFakeHelper()
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const held = {
      ...helper,
      call: async (...args: Parameters<typeof helper.call>) => {
        await gate
        return helper.call(...args)
      },
    } as typeof helper
    const t = await createTestCore({
      script: [call('c1', 'computer_snapshot', {}), say('never')],
      config: { computer: { enabled: true } },
      deps: {
        os: MAC,
        computerHelper: {
          exists: () => true,
          trust: () => Promise.resolve({ ok: true }),
          connect: () => held,
        },
      },
    })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'look', skill: 'computer' })
    await waitFor(
      () => helper.methods().length === 0 && t.core.pendingAsk(turn.turnId) === undefined,
    )
    t.core.cancel(turn.turnId)
    const events = await collect(turn.events)
    await turn.done
    expect(checkTurnStream(events)).toEqual([])
    const stored = (await t.core.sessions.get(session.id)).events.length
    release()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect((await t.core.sessions.get(session.id)).events).toHaveLength(stored)
    expect(events.at(-1)?.type).toBe('turn.state')
  })

  it('closes the card with a denied verdict when the turn is cancelled while it is open', async () => {
    const { t, session } = await setup({
      script: [call('c1', 'computer_snapshot', {}), say('never')],
    })
    const turn = await t.core.startTurn(session.id, { text: 'look', skill: 'computer' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    t.core.cancel(turn.turnId)
    const events = await collect(turn.events)
    expect(checkTurnStream(events)).toEqual([])
    const verdict = events.find((e) => e.type === 'approval.verdict')
    expect(verdict).toMatchObject({ verdict: { decision: 'deny_all' } })
    expect(t.core.pendingAsk(turn.turnId)).toBeUndefined()
  })

  it('a stale answer to an earlier card cannot answer a re-asked one', async () => {
    const { t, session } = await setup({
      script: [
        call('c1', 'computer_snapshot', {}),
        call('c2', 'computer_snapshot', {}),
        say('done'),
      ],
    })
    const turn = await t.core.startTurn(session.id, { text: 'look', skill: 'computer' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const first = approvalOf(t.core.pendingAsk(turn.turnId))
    await t.core.answer(turn.turnId, { kind: 'approval', askId: first.id, decision: 'deny_all' })
    await waitFor(() => {
      const next = t.core.pendingAsk(turn.turnId)
      return next !== undefined && approvalOf(next).id !== first.id
    })
    const second = approvalOf(t.core.pendingAsk(turn.turnId))
    expect(second.id).not.toBe(first.id)
    await expect(
      t.core.answer(turn.turnId, { kind: 'approval', askId: first.id, decision: 'approve_all' }),
    ).rejects.toMatchObject({ code: 'validation' })
    await t.core.answer(turn.turnId, { kind: 'approval', askId: second.id, decision: 'deny_all' })
    await collect(turn.events)
  })

  it('the computer tools outlast the default tool timeout, and opening an app needs no confirm', async () => {
    const assembly = assemble(
      {
        runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
        dataDir: '/Users/tester/data',
        workspaceRoots: ['/Users/tester/w'],
        ddgs: false,
        search: {},
        keepAliveSeconds: 1800,
        allowColdLoad: false,
        computer: { enabled: true },
      },
      { env: { HOME: '/Users/tester' }, realpath: (p) => p, os: MAC },
    )
    const tools = await assembly.kit.computer.prepare(() => Promise.reject(new Error('unused')))
    expect(tools.every((tool) => (tool.timeoutMs ?? 0) >= 10 * 60_000)).toBe(true)
    expect(tools.find((tool) => tool.spec.name === 'computer_open_app')?.tier).toBe('auto')
  })

  it('the shell gate does not let a command write into the helpers folder', async () => {
    const data = '/Users/tester/Library/Application Support/SIRUS'
    const assembly = assemble(
      {
        runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
        dataDir: data,
        workspaceRoots: ['/Users/tester/w'],
        ddgs: false,
        search: {},
        keepAliveSeconds: 1800,
        allowColdLoad: false,
      },
      { env: { HOME: '/Users/tester' }, realpath: (p) => p, os: MAC },
    )
    const shell = assembly.kit.coding.find((tool) => tool.spec.name === 'run_shell')
    if (shell === undefined) throw new Error('no run_shell')
    const decide = (command: string) =>
      assembly.policy.decide(
        { id: 'c', name: 'run_shell', arguments: { command } } satisfies ToolCall,
        shell,
        {
          turnId: 't',
          cwd: '/Users/tester/w',
        } as unknown as TurnInput,
      )
    for (const command of [
      `touch "${data}/helpers/x"`,
      `cp /bin/ls "${data}/helpers/SIRUS Helper.app"`,
      `echo hi > "${data}/helpers/x"`,
      `rm -rf "${data}/helpers"`,
      `echo {} > "${data}/computer-grants.json"`,
    ]) {
      expect((await decide(command)).action, command).not.toBe('run')
    }
  })

  it('moves a corrupt grants file aside, tells the user once, and does not lose it', async () => {
    const { t, session } = await setup({
      script: [call('c1', 'computer_snapshot', {}), say('x'), say('y')],
    })
    await writeFile(join(t.dataDir, 'computer-grants.json'), '{not json')
    const turn = await t.core.startTurn(session.id, { text: 'look', skill: 'computer' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const card = approvalOf(t.core.pendingAsk(turn.turnId))
    await t.core.answer(turn.turnId, { kind: 'approval', askId: card.id, decision: 'deny_all' })
    const events = await collect(turn.events)
    const notes = events.flatMap((e) => (e.type === 'progress.note' ? [e.text] : []))
    expect(
      notes.some((text) =>
        text.includes('could not read the saved app permissions'.replace('could', 'Could')),
      ),
    ).toBe(true)
    expect(events[0]?.type).toBe('turn.started')
    const kept = (await readdir(t.dataDir)).filter((name) =>
      name.startsWith('computer-grants.corrupt-'),
    )
    expect(kept).toHaveLength(1)
    expect(await readFile(join(t.dataDir, kept[0] ?? ''), 'utf8')).toBe('{not json')
  })
})
