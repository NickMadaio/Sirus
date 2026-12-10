import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { TurnEnvelope } from '@sirus/app-api'
import { createSirusCore } from '@sirus/runtime'
import { startFakeOllama, type FakeOllama, type FakeOllamaOptions } from './testing/fake-ollama.js'
import { startTestServer, until, type TestServer } from './testing/harness.js'

const GIB = 1024 ** 3
const ARCH = { layers: 28, heads: 24, kvHeads: 8, embedding: 3072 }

const THEIRS = [
  { name: 'qwen3.5:9b', sizeBytes: 6.6 * GIB, contextLength: 8192 },
  { name: 'qwen3.5:4b-q4_K_M', sizeBytes: 3.4 * GIB, contextLength: 8192 },
]

let fake: FakeOllama | undefined
let server: TestServer | undefined
afterEach(async () => {
  await server?.stop()
  await fake?.close()
  server = undefined
  fake = undefined
})

interface Scene {
  readonly fake: FakeOllama
  readonly server: TestServer
  readonly turns: TurnEnvelope[]
}

async function scene(options: FakeOllamaOptions, availableGiB: number): Promise<Scene> {
  fake = await startFakeOllama(options)
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sirus-cold-')))
  const workspace = join(dir, 'ws')
  mkdirSync(workspace, { recursive: true })
  const core = createSirusCore(
    {
      runtime: { kind: 'ollama', baseUrl: fake.url },
      dataDir: join(dir, 'data'),
      workspaceRoots: [workspace],
      generalFolder: workspace,
      allowColdLoad: false,
    },
    {
      env: { HOME: dir, PATH: process.env.PATH ?? '/usr/bin:/bin' },
      totalMemBytes: 32 * GIB,
      availableMemBytes: () => Promise.resolve(availableGiB * GIB),
    },
  )
  server = await startTestServer({ heartbeatMs: 1000, serve: core })
  const turns: TurnEnvelope[] = []
  server.client.stream(
    (envelope) => turns.push(envelope),
    () => undefined,
  )
  await until(() => turns.length === 0)
  return { fake, server, turns }
}

const questionsOf = (turns: readonly TurnEnvelope[]) =>
  turns.flatMap((envelope) => (envelope.event.type === 'question' ? [envelope.event.question] : []))

const textOf = (turns: readonly TurnEnvelope[]): string =>
  JSON.stringify(turns.map((envelope) => envelope.event))

describe('a composer turn on a model that is not loaded (real core, fake Ollama over HTTP)', () => {
  const models = [
    { name: 'qwen3.5:9b', sizeBytes: 6.6 * GIB },
    { name: 'qwen3.5:4b-q4_K_M', sizeBytes: 3.4 * GIB },
    { name: 'llama3.2:3b', sizeBytes: 2 * GIB, arch: ARCH },
  ]

  it('asks, loads on a yes (warm /api/generate), then runs the turn on the picked model', async () => {
    const s = await scene({ models, loaded: THEIRS }, 14)
    const session = await s.server.client.createSession({})
    const { turnId } = await s.server.client.startTurn(session.id, {
      text: 'hello',
      model: 'llama3.2:3b',
    })
    await until(() => questionsOf(s.turns).length === 1)
    const [question] = questionsOf(s.turns)
    expect(question?.prompt).toMatch(/Load llama3\.2:3b\?.*needs about .*free/s)
    expect(textOf(s.turns)).not.toContain('is not loaded')
    // Nothing is loaded or chatted until the user says yes.
    expect(
      s.fake.requests().some((r) => r.path === '/api/generate' || r.path === '/api/chat'),
    ).toBe(false)

    await s.server.client.answer(turnId, {
      kind: 'question',
      askId: question?.id ?? '',
      choice: 'load',
    })
    await until(() => s.turns.some((e) => e.event.type === 'final'))

    const warm = s.fake.requests().find((r) => r.path === '/api/generate')
    expect(warm?.body).toMatchObject({ model: 'llama3.2:3b', prompt: '' })
    const chat = s.fake.requests().filter((r) => r.path === '/api/chat')
    expect(chat.length).toBeGreaterThan(0)
    expect(chat.every((r) => r.body.model === 'llama3.2:3b')).toBe(true)
    expect(s.fake.loaded().map((m) => m.name)).toContain('llama3.2:3b')
    expect(textOf(s.turns)).toContain('hello')
  })

  it('lowers the context instead of refusing when a smaller window is what fits', async () => {
    const s = await scene({ models, loaded: THEIRS }, 7.5)
    const session = await s.server.client.createSession({})
    const { turnId } = await s.server.client.startTurn(session.id, {
      text: 'hello',
      model: 'llama3.2:3b',
    })
    await until(() => questionsOf(s.turns).length === 1)
    const [question] = questionsOf(s.turns)
    expect(question?.prompt).toMatch(/16K-token context instead of 32K/)
    await s.server.client.answer(turnId, {
      kind: 'question',
      askId: question?.id ?? '',
      choice: 'load',
    })
    await until(() => s.turns.some((e) => e.event.type === 'final'))
    const warm = s.fake.requests().find((r) => r.path === '/api/generate')
    expect(warm?.body.options).toMatchObject({ num_ctx: 16384 })
  })

  it('explains a model that cannot fit, with the numbers and whose models stay', async () => {
    const s = await scene({ models, loaded: THEIRS }, 3)
    const session = await s.server.client.createSession({})
    await s.server.client.startTurn(session.id, { text: 'hello', model: 'llama3.2:3b' })
    await until(() => questionsOf(s.turns).length === 1)
    const prompt = questionsOf(s.turns)[0]?.prompt ?? ''
    expect(prompt).toMatch(/llama3\.2:3b needs about [\d.]+ GB, but only [\d.]+ (GB|MB) is free/)
    expect(prompt).toContain('qwen3.5:9b, qwen3.5:4b-q4_K_M were loaded by another app')
    expect(prompt).toContain("SIRUS will not unload another app's models")
    expect(prompt).toContain('Use qwen3.5:9b, which is already loaded, instead?')
    expect(prompt).not.toContain('is not loaded')
    expect(s.fake.requests().some((r) => r.path === '/api/generate')).toBe(false)
  })
})
