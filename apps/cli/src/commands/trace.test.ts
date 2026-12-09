import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { listTraces } from '@sirus/trace'
import { describe, expect, it } from 'vitest'
import { resolveDataDirs } from '../paths.js'
import { run } from '../run.js'
import {
  callTool,
  captureIo,
  createFakeEnv,
  createFakeProvider,
  loadedModel,
  modelInfo,
  say,
} from '../testing/fakes.js'
import type { CliEnv } from '../env.js'

async function makeTurn(env: CliEnv, prompt: string): Promise<string> {
  const cap = captureIo()
  const code = await run(['chat', '--demo-tools', '--mode', 'native', prompt], cap.io, () => env)
  expect(code).toBe(0)
  const traces = await listTraces(resolveDataDirs(env).traces)
  const first = traces[0]
  if (first === undefined) throw new Error('no trace written')
  return first.turnId
}

function chatEnv(): CliEnv {
  return createFakeEnv({
    provider: createFakeProvider({
      models: [modelInfo('qwen:4b')],
      loaded: [loadedModel('qwen:4b', 16384)],
      script: [callTool('c1', 'calculate', { expr: '17*23' }), say('It is 391.')],
    }),
  })
}

async function trace(env: CliEnv, args: readonly string[]) {
  const cap = captureIo()
  const code = await run(['--no-color', 'trace', ...args], cap.io, () => env)
  return { code, out: cap.out(), err: cap.err() }
}

describe('sirus trace', () => {
  it('says so when there are no traces', async () => {
    const result = await trace(createFakeEnv(), ['list'])
    expect(result.out).toContain('No traces yet in')
    expect((await trace(createFakeEnv(), ['show', 'turn_1'])).err).toContain('No trace for turn')
  })

  it('lists saved turns, honouring --limit', async () => {
    const env = chatEnv()
    const turnId = await makeTurn(env, 'What is 17*23?')
    const listed = await trace(env, ['list'])
    expect(listed.code).toBe(0)
    expect(listed.out).toContain('TURN')
    expect(listed.out).toContain(turnId)
    expect(listed.out).toContain('done')
    const none = await trace(env, ['list', '--limit', '0'])
    expect(none.code).toBe(1)
    expect(none.err).toContain('Invalid trace options')
  })

  it('replays a turn through the same renderer as the live chat', async () => {
    const env = chatEnv()
    const cap = captureIo()
    await run(
      ['--no-color', 'chat', '--demo-tools', '--mode', 'native', 'What is 17*23?'],
      cap.io,
      () => env,
    )
    const turnId = (await listTraces(resolveDataDirs(env).traces))[0]?.turnId ?? ''
    const shown = await trace(env, ['show', turnId])
    expect(shown.code).toBe(0)
    expect(shown.out).toContain(`trace ${turnId}`)
    expect(shown.out).toContain('› What is 17*23? [fake/qwen:4b]')
    const live = cap.out().slice(cap.out().indexOf('▸ step 1'))
    const replayed = shown.out.slice(shown.out.indexOf('▸ step 1'))
    expect(replayed).toBe(live)
    expect(replayed).toContain('⚙ calculate {"expr":"17*23"} → 391')
  })

  it('finds a turn by a unique prefix, and rejects an ambiguous or odd one', async () => {
    const env = chatEnv()
    const turnId = await makeTurn(env, 'What is 17*23?')
    expect((await trace(env, ['show', turnId.slice(0, 8)])).code).toBe(0)
    expect((await trace(env, ['show', 'turn_zzz'])).err).toContain('No trace for turn "turn_zzz"')
    expect((await trace(env, ['show', '../etc'])).err).toContain('Invalid turn id')
  })

  it('rejects a prefix that matches more than one turn', async () => {
    const env = createFakeEnv()
    const dir = join(resolveDataDirs(env).traces, '2026-12-09')
    mkdirSync(dir, { recursive: true })
    for (const id of ['turn_aa', 'turn_ab']) {
      const data = {
        turnId: id,
        seq: 0,
        ts: '2026-12-09T10:00:00.000Z',
        type: 'turn.state',
        state: 'working',
      }
      const record = { ts: data.ts, turnId: id, kind: 'event', data }
      writeFileSync(join(dir, `${id}.jsonl`), JSON.stringify(record))
    }
    expect((await trace(env, ['show', 'turn_a'])).err).toContain('"turn_a" matches 2 turns')
  })

  it('shows what is there for a turn that never finished, and skips unreadable lines', async () => {
    const env = createFakeEnv()
    const dir = join(resolveDataDirs(env).traces, '2026-12-09')
    mkdirSync(dir, { recursive: true })
    const line = (seq: number, data: Record<string, unknown>) =>
      JSON.stringify({
        ts: '2026-12-09T10:00:00.000Z',
        turnId: 'turn_crash',
        kind: 'event',
        data: { turnId: 'turn_crash', seq, ts: '2026-12-09T10:00:00.000Z', ...data },
      })
    writeFileSync(
      join(dir, 'turn_crash.jsonl'),
      [
        line(0, {
          type: 'turn.started',
          mode: 'chat',
          model: { provider: 'ollama', name: 'm' },
          text: 'half done',
        }),
        'not json at all',
        line(1, { type: 'step.started', stepId: 's1', title: 'Step 1' }),
      ].join('\n'),
    )
    const result = await trace(env, ['show', 'turn_crash'])
    expect(result.code).toBe(0)
    expect(result.err).toContain('does not replay as a valid turn')
    expect(result.err).toContain('skipped 1 unreadable line')
    expect(result.out).toContain('› half done')
    expect(result.out).toContain('▸ step 1')
  })
})
