import {
  createToolRegistry,
  defineTool,
  toolOk,
  type ModelProvider,
  type ToolDefinition,
} from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'
import { PROBE_VERSION, createProfileStore } from '@sirus/models'
import { listTraces } from '@sirus/trace'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createLineQueue } from '../line-queue.js'
import { resolveDataDirs } from '../paths.js'
import { run } from '../run.js'
import {
  DIGEST,
  callTool,
  callTools,
  captureIo,
  createFakeEnv,
  createFakeProvider,
  createManualInterrupts,
  hang,
  loadedModel,
  modelInfo,
  say,
  scriptedLines,
  type FakeEnvOptions,
  type FakeProvider,
  type Reply,
} from '../testing/fakes.js'

const GIB = 1024 ** 3

interface Scenario {
  readonly script?: readonly Reply[]
  readonly loaded?: readonly ReturnType<typeof loadedModel>[]
  readonly env?: FakeEnvOptions
  readonly models?: readonly ReturnType<typeof modelInfo>[]
  readonly loadable?: boolean
}

function scenario(options: Scenario = {}) {
  const provider = createFakeProvider({
    models: options.models ?? [modelInfo('qwen:4b')],
    loaded: options.loaded ?? [loadedModel('qwen:4b', 16384)],
    ...(options.loadable === true ? { loadable: true } : {}),
    script: options.script ?? [],
  })
  const env = createFakeEnv({ provider, ...options.env })
  return { provider, env }
}

async function chat(args: readonly string[], options: Scenario = {}) {
  const { provider, env } = scenario(options)
  const cap = captureIo()
  const code = await run(['--no-color', 'chat', ...args], cap.io, () => env)
  return { code, out: cap.out(), err: cap.err(), provider, env }
}

describe('sirus chat with a prompt', () => {
  it('runs one turn with a tool, renders it, and says it used the default profile', async () => {
    const result = await chat(['--demo-tools', '--mode', 'native', 'What is 17*23?'], {
      script: [callTool('c1', 'calculate', { expr: '17*23' }), say('17 times 23 is 391.')],
    })
    expect(result.code).toBe(0)
    expect(result.out).toContain('qwen:4b · context 16384')
    expect(result.out).toContain('call mode native (chosen with --mode)')
    expect(result.out).toContain('demo tools only')
    expect(result.out).toContain('▸ step 1')
    expect(result.out).toContain('⚙ calculate {"expr":"17*23"} → 391')
    expect(result.out).toContain('17 times 23 is 391.')
    expect(result.out).toMatch(/· 2 steps · 1 tool call · 0 repairs · 30 tokens · .* · answered/)
    expect(result.provider.requests()[0]).toMatchObject({ numCtx: 16384, model: 'qwen:4b' })
  })

  it('says when it falls back to the default profile, and works in json mode', async () => {
    const result = await chat(['hello'], {
      script: [say('{"action":"final","answer":"Hi!"}')],
    })
    expect(result.code).toBe(0)
    expect(result.out).toContain('call mode json (default: this model has not been probed)')
    expect(result.out).toContain('Hi!')
  })

  it('uses the stored profile when there is a fresh one', async () => {
    const { provider, env } = scenario({ script: [say('hello back')] })
    await createProfileStore(resolveDataDirs(env).profiles).write(
      sampleProfile({ model: 'qwen:4b', digest: DIGEST, probeVersion: PROBE_VERSION }),
    )
    const cap = captureIo()
    const code = await run(['chat', 'hello'], cap.io, () => env)
    expect(code).toBe(0)
    expect(cap.out()).toContain('call mode native (from its profile)')
    expect(provider.requests()).toHaveLength(1)
  })

  it('writes a trace that lists and replays', async () => {
    const { env } = scenario({ script: [say('hello back')] })
    const cap = captureIo()
    await run(['chat', '--mode', 'native', 'hello'], cap.io, () => env)
    const traces = await listTraces(resolveDataDirs(env).traces)
    expect(traces).toHaveLength(1)
    expect(traces[0]?.finalState).toBe('done')
    expect(traces[0]?.recordCount).toBeGreaterThan(5)
  })

  it('passes --mode chat as no tools at all', async () => {
    const result = await chat(['--mode', 'chat', 'hi'], { script: [say('plain reply')] })
    expect(result.out).toContain('plain reply')
    expect(result.provider.requests()[0]?.tools).toBeUndefined()
  })

  it('exits non-zero when the turn does not finish', async () => {
    const result = await chat(['--demo-tools', '--mode', 'native', 'hi'], {
      script: [
        callTool('c1', 'calculate', { expr: '1+1' }),
        callTool('c2', 'calculate', { expr: '1+1' }),
        callTool('c3', 'calculate', { expr: '1+1' }),
      ],
    })
    expect(result.code).toBe(1)
    expect(result.out).toContain('error (loop_detected)')
  })
})

describe('sirus chat load safety', () => {
  it('refuses a cold model without --yes and sends no request', async () => {
    const result = await chat(['--model', 'qwen:4b', 'hi'], { loaded: [] })
    expect(result.code).toBe(2)
    expect(result.err).toContain('qwen:4b is not loaded')
    expect(result.err).toContain('--yes')
    expect(result.provider.requests()).toHaveLength(0)
  })

  it('goes ahead with --yes, at the tier default context', async () => {
    const result = await chat(['--model', 'qwen:4b', '--yes', '--mode', 'chat', 'hi'], {
      loaded: [],
      script: [say('ok')],
    })
    expect(result.code).toBe(0)
    expect(result.out).toContain('Loading qwen:4b at 32768 tokens.')
    expect(result.provider.requests()[0]?.numCtx).toBe(32768)
  })

  it('refuses a --num-ctx that would reload a loaded model, unless --yes', async () => {
    const refused = await chat(['--num-ctx', '8192', 'hi'])
    expect(refused.code).toBe(2)
    expect(refused.err).toContain('reloads')
    const allowed = await chat(['--num-ctx', '8192', '--yes', '--mode', 'chat', 'hi'], {
      script: [say('ok')],
    })
    expect(allowed.code).toBe(0)
    expect(allowed.provider.requests()[0]?.numCtx).toBe(8192)
  })

  it('refuses when the memory is not there, even with --yes', async () => {
    const result = await chat(['--model', 'qwen:4b', '--yes', 'hi'], {
      loaded: [],
      env: { totalMemBytes: 2 * GIB },
    })
    expect(result.code).toBe(2)
    expect(result.err).toContain('needs more memory')
  })

  it('does not apply to an OpenAI-compatible server', async () => {
    const provider = createFakeProvider({
      kind: 'openai-compatible',
      models: [modelInfo('m')],
      script: [say('ok')],
    })
    const env = createFakeEnv({ provider })
    const cap = captureIo()
    const code = await run(
      [
        '--runtime',
        'openai',
        '--base-url',
        'http://127.0.0.1:8080',
        'chat',
        '--model',
        'm',
        '--mode',
        'chat',
        'hi',
      ],
      cap.io,
      () => env,
    )
    expect(code).toBe(0)
    expect(provider.requests()).toHaveLength(1)
  })
})

describe('sirus chat keep_alive', () => {
  it('never shortens a model another app loaded: remaining time plus a margin', async () => {
    const result = await chat(['--demo-tools', '--mode', 'native', 'What is 17*23?'], {
      script: [callTool('c1', 'calculate', { expr: '17*23' }), say('391')],
    })
    // The fake model expires two hours after the fake clock: 7200 s + 60 s.
    expect(result.provider.requests().map((r) => r.keepAlive)).toEqual([7260, 7260])
  })

  it('asks for the 30-minute default for a model SIRUS loads itself', async () => {
    const result = await chat(['--model', 'qwen:4b', '--yes', '--mode', 'chat', 'hi'], {
      loaded: [],
      script: [say('ok')],
    })
    expect(result.provider.requests()[0]?.keepAlive).toBe(1800)
  })

  it('never asks for 0', async () => {
    const result = await chat(['--mode', 'chat', 'hi'], { script: [say('ok')] })
    expect(result.provider.requests().every((r) => r.keepAlive !== 0)).toBe(true)
  })

  it('sends none to an OpenAI-compatible server', async () => {
    const provider = createFakeProvider({
      kind: 'openai-compatible',
      models: [modelInfo('m')],
      script: [say('ok')],
    })
    const cap = captureIo()
    const args = ['--runtime', 'openai', '--base-url', 'http://127.0.0.1:8080']
    await run([...args, 'chat', '--model', 'm', '--mode', 'chat', 'hi'], cap.io, () =>
      createFakeEnv({ provider }),
    )
    expect(provider.requests().some((request) => 'keepAlive' in request)).toBe(false)
  })
})

describe('sirus chat with nothing loaded', () => {
  it('with --yes, loads an installed model that fits and answers', async () => {
    const result = await chat(['--yes', '--mode', 'chat', 'hi'], {
      loaded: [],
      loadable: true,
      script: [say('ok')],
    })
    expect(result.code).toBe(0)
    expect(result.provider.requests()[0]?.model).toBe('qwen:4b')
  })

  it('says what to do when nothing is installed', async () => {
    const result = await chat(['hi'], { loaded: [], loadable: true, models: [] })
    expect(result.code).toBe(1)
    expect(result.err).toContain('ollama pull')
  })

  it('says nothing fits when the installed model is too big', async () => {
    const huge = modelInfo('huge:70b', { sizeBytes: 200 * GIB })
    const result = await chat(['hi'], { loaded: [], loadable: true, models: [huge] })
    expect(result.code).toBe(1)
    expect(result.err).toContain('No model fits in memory right now')
  })
})

describe('sirus chat model choice and errors', () => {
  it('needs a model when nothing is loaded, and takes the first loaded one otherwise', async () => {
    const none = await chat(['hi'], { loaded: [] })
    expect(none.code).toBe(1)
    expect(none.err).toContain('No model was chosen')
    const two = await chat(['--mode', 'chat', 'hi'], {
      loaded: [loadedModel('qwen:4b', 16384), loadedModel('other:1b', 4096)],
      script: [say('ok')],
    })
    expect(two.code).toBe(0)
    expect(two.provider.requests()[0]?.model).toBe('qwen:4b')
  })

  it('names the installed models when the choice is unknown', async () => {
    const result = await chat(['--model', 'nope', 'hi'])
    expect(result.err).toContain('Model "nope" is not installed. Installed: qwen:4b')
  })

  it('rejects bad options', async () => {
    expect((await chat(['--mode', 'fast', 'hi'])).err).toContain('Invalid chat options')
    expect((await chat(['--num-ctx', '12', 'hi'])).err).toContain('Invalid chat options')
  })

  it('explains an unreachable runtime', async () => {
    const env = createFakeEnv({ provider: createFakeProvider({ unreachable: true }) })
    const cap = captureIo()
    expect(await run(['chat', 'hi'], cap.io, () => env)).toBe(1)
    expect(cap.err()).toContain('Could not reach the ollama runtime')
  })
})

describe('sirus chat REPL', () => {
  it('reads lines from stdin, keeps history across turns, and stops at /exit', async () => {
    const result = await chat(['--mode', 'chat'], {
      script: [say('Nice to meet you.'), say('You said hello.')],
      env: { lines: scriptedLines(['hello', '', '  what did I say?  ', '/exit', 'never read']) },
    })
    expect(result.code).toBe(0)
    expect(result.out).toContain('Type /exit to quit')
    expect(result.out).toContain('Nice to meet you.')
    expect(result.out).toContain('You said hello.')
    const requests = result.provider.requests()
    expect(requests).toHaveLength(2)
    const second = requests[1]?.messages.map((m) => `${m.role}:${m.content}`) ?? []
    expect(second).toContain('user:hello')
    expect(second).toContain('assistant:Nice to meet you.')
    expect(second.at(-1)).toBe('user:what did I say?')
    expect(result.out.match(/› /g)).toHaveLength(4)
  })

  it('keeps the tool calls and results of earlier turns in the history', async () => {
    const result = await chat(['--demo-tools', '--mode', 'native'], {
      script: [
        callTool('c1', 'calculate', { expr: '17*23' }),
        say('It is 391.'),
        say('You asked for 17*23.'),
      ],
      env: { lines: scriptedLines(['what is 17*23?', 'what did I ask?', '/exit']) },
    })
    const third = result.provider.requests()[2]?.messages ?? []
    const roles = third.map((m) => m.role)
    expect(roles).toEqual(['system', 'user', 'assistant', 'tool', 'assistant', 'user'])
    expect(third[2]).toMatchObject({ toolCalls: [{ id: 'c1', name: 'calculate' }] })
    expect(third[3]).toMatchObject({ toolCallId: 'c1', content: '391' })
  })

  it('caps the history by a character budget, dropping the oldest exchanges but the first message', async () => {
    const long = 'x'.repeat(5000)
    const result = await chat(['--mode', 'chat', '--num-ctx', '4096', '--yes'], {
      script: [say(long), say(long), say(long), say('ok')],
      env: { lines: scriptedLines(['one', 'two', 'three', 'four', '/exit']) },
    })
    const last = (result.provider.requests()[3]?.messages ?? []).map((m) => m.content)
    // The first message is pinned for compaction; the rest of the old exchanges go.
    expect(last).toContain('one')
    expect(last).not.toContain('two')
    expect(last).toContain('three')
    expect(last.at(-1)).toBe('four')
  })

  it('ends at the end of input', async () => {
    const result = await chat(['--mode', 'chat'], {
      script: [say('one')],
      env: { lines: scriptedLines(['hi']) },
    })
    expect(result.code).toBe(0)
    expect(result.provider.requests()).toHaveLength(1)
  })

  it('asks for approval in the terminal and honours a partial answer', async () => {
    let written: readonly string[] = []
    const writeNote: ToolDefinition = defineTool({
      name: 'write_note',
      description: 'Write a note.',
      inputSchema: z.object({ text: z.string() }),
      tier: 'confirm',
      sideEffects: 'local',
      run: ({ text }) => {
        written = [...written, text]
        return Promise.resolve(toolOk(`wrote ${text}`))
      },
    })
    const result = await chat(['--demo-tools', '--mode', 'native'], {
      script: [
        callTools([
          { id: 'c1', name: 'write_note', arguments: { text: 'alpha' } },
          { id: 'c2', name: 'write_note', arguments: { text: 'beta' } },
        ]),
        say('Saved the first one.'),
      ],
      env: {
        lines: scriptedLines(['save two notes', 'only 1', '/exit']),
        createTools: () => createToolRegistry([writeNote]),
      },
    })
    expect(result.out).toContain('? Allow 2 actions?')
    expect(result.out).toContain('1. write_note [medium risk]')
    expect(result.out).toContain('Approve? [y / n / only 1 and 3]')
    expect(result.out).toContain('→ approved 1 only')
    expect(result.out).toContain('⚙ write_note {"text":"alpha"} → wrote alpha')
    expect(result.out).toContain('denied')
    expect(written).toEqual(['alpha'])
  })

  it('denies when the approval answer stays unclear, and when input ends', async () => {
    const confirmTool = defineTool({
      name: 'danger',
      description: 'Do something.',
      inputSchema: z.object({}),
      tier: 'confirm',
      sideEffects: 'external',
      run: () => Promise.resolve(toolOk('done')),
    })
    const toolCall = callTool('c1', 'danger', {})
    const unclear = await chat(['--demo-tools', '--mode', 'native'], {
      script: [toolCall, say('Could not.')],
      env: {
        lines: scriptedLines(['go', 'hmm', 'dunno', 'maybe later']),
        createTools: () => createToolRegistry([confirmTool]),
      },
    })
    expect(unclear.out).toContain('Nothing approved.')
    expect(unclear.out).toContain('→ denied all')
    const ended = await chat(['--demo-tools', '--mode', 'native', 'go'], {
      script: [toolCall, say('Could not.')],
      env: { createTools: () => createToolRegistry([confirmTool]) },
    })
    expect(ended.out).toContain('→ denied all')
  })
})

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setTimeout(r, 5))
  if (!check()) throw new Error('timed out waiting')
}

describe('sirus chat Ctrl+C', () => {
  it('cancels the running turn on the first press', async () => {
    const interrupts = createManualInterrupts()
    const { provider, env } = scenario({ script: [hang], env: { interrupts } })
    const cap = captureIo()
    const finished = run(['--no-color', 'chat', '--mode', 'chat', 'wait'], cap.io, () => env)
    await until(() => provider.requests().length === 1)
    interrupts.fire()
    expect(await finished).toBe(130)
    expect(cap.err()).toContain('Cancelling')
    expect(cap.out()).toContain('· cancelled')
  })

  it('cancels one turn, keeps the chat going, and exits only after a hint at the new prompt', async () => {
    const interrupts = createManualInterrupts()
    const lines = createLineQueue()
    lines.push('first')
    const { provider, env } = scenario({ script: [hang], env: { interrupts, lines } })
    const cap = captureIo()
    const finished = run(['--no-color', 'chat', '--mode', 'chat'], cap.io, () => env)
    await until(() => provider.requests().length === 1)
    interrupts.fire()
    await until(() => cap.out().includes('· cancelled'))
    await until(() => cap.out().endsWith('› '))
    interrupts.fire()
    expect(cap.err()).toContain('(press Ctrl+C again to exit)')
    expect(cap.err().match(/press Ctrl\+C again to exit/g)).toHaveLength(2)
    interrupts.fire()
    expect(await finished).toBe(130)
    expect(provider.requests()).toHaveLength(1)
  })

  it('hints on a press at an idle prompt, and exits on the next', async () => {
    const interrupts = createManualInterrupts()
    const lines = createLineQueue()
    const { env } = scenario({ env: { interrupts, lines } })
    const cap = captureIo()
    const finished = run(['--no-color', 'chat', '--mode', 'chat'], cap.io, () => env)
    await until(() => cap.out().endsWith('› '))
    interrupts.fire()
    expect(cap.err()).toContain('press Ctrl+C again to exit')
    interrupts.fire()
    expect(await finished).toBe(130)
  })

  it('cancels a turn that is waiting for an approval answer', async () => {
    const interrupts = createManualInterrupts()
    const lines = createLineQueue()
    lines.push('go')
    const confirmTool = defineTool({
      name: 'danger',
      description: 'Do something.',
      inputSchema: z.object({}),
      tier: 'confirm',
      sideEffects: 'external',
      run: () => Promise.resolve(toolOk('done')),
    })
    const { provider, env } = scenario({
      script: [callTool('c1', 'danger', {})],
      env: { interrupts, lines, createTools: () => createToolRegistry([confirmTool]) },
    })
    const cap = captureIo()
    const finished = run(
      ['--no-color', 'chat', '--demo-tools', '--mode', 'native'],
      cap.io,
      () => env,
    )
    await until(() => cap.out().includes('Approve?'))
    interrupts.fire()
    await until(() => cap.out().includes('· cancelled'))
    await until(() => cap.out().endsWith('› '))
    interrupts.fire()
    interrupts.fire()
    expect(await finished).toBe(130)
    expect(provider.requests()).toHaveLength(1)
  })
})

describe('type check helpers', () => {
  it('keeps the fake provider assignable to ModelProvider', () => {
    const provider: ModelProvider = createFakeProvider()
    const narrowed: FakeProvider = createFakeProvider()
    expect(provider.id).toBe(narrowed.id)
  })
})

describe('sirus chat --computer', () => {
  it('explains that computer use is macOS only elsewhere, and sends no request', async () => {
    const result = await chat(['--computer', '--skill', 'computer', 'look at my screen'])
    expect(result.code).not.toBe(0)
    expect(result.err).toContain('only available on macOS')
    expect(result.provider.requests()).toHaveLength(0)
  })

  it('is off on a Mac unless --computer is given', async () => {
    const result = await chat(['--skill', 'computer', 'look at my screen'], {
      env: { platform: 'darwin' },
    })
    expect(result.code).not.toBe(0)
    expect(result.err).toContain('--computer')
    expect(result.provider.requests()).toHaveLength(0)
  })

  it('offers the computer tools for the session when it is given, without starting a helper', async () => {
    const result = await chat(['--computer', '--skill', 'computer', '--mode', 'native', 'hi'], {
      env: { platform: 'darwin' },
      script: [say('Hello.')],
    })
    expect(result.code).toBe(0)
    const names = (result.provider.requests()[0]?.tools ?? []).map((tool) => tool.name)
    expect(names).toContain('computer_snapshot')
    expect(names).toContain('computer_click')
  })
})

describe('sirus chat --screen', () => {
  const askModel = ['--mode', 'native', 'hi']
  const toolNames = (result: Awaited<ReturnType<typeof chat>>) =>
    (result.provider.requests()[0]?.tools ?? []).map((tool) => tool.name)

  it('offers look_at_screen on a Mac when it is given, without starting a helper', async () => {
    const result = await chat(['--screen', ...askModel], {
      env: { platform: 'darwin' },
      script: [say('Hello.')],
    })
    expect(result.err).toBe('')
    expect(result.code).toBe(0)
    expect(toolNames(result)).toContain('look_at_screen')
    expect(toolNames(result)).not.toContain('computer_click')
  })

  it('leaves it out unless the flag is given', async () => {
    const result = await chat(askModel, { env: { platform: 'darwin' }, script: [say('Hello.')] })
    expect(result.code).toBe(0)
    expect(toolNames(result)).not.toContain('look_at_screen')
  })

  it('is independent of --computer', async () => {
    const result = await chat(['--computer', ...askModel], {
      env: { platform: 'darwin' },
      script: [say('Hello.')],
    })
    expect(toolNames(result)).not.toContain('look_at_screen')
  })
})
