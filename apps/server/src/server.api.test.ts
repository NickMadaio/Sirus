import { readFile, stat } from 'node:fs/promises'
import { ROUTES, SettingsSchema, AppApiError } from '@sirus/app-api'
import { SirusError } from '@sirus/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, startTestServer, until, type TestServer } from './testing/harness.js'

let t: TestServer
beforeEach(async () => {
  t = await startTestServer()
})
afterEach(async () => {
  await t.stop()
})

async function errorOf(promise: Promise<unknown>): Promise<AppApiError> {
  const error = await promise.then(
    () => undefined,
    (cause: unknown) => cause,
  )
  expect(error).toBeInstanceOf(AppApiError)
  return error as AppApiError
}

describe('read routes', () => {
  it('answers health with the version and the runtime', async () => {
    expect(await t.client.health()).toEqual({
      ok: true,
      version: '1.2.3',
      runtime: { kind: 'ollama', url: 'http://127.0.0.1:11434', reachable: true },
    })
  })

  it('maps models to the app shape', async () => {
    t.core.setModels({
      errors: [],
      models: [
        {
          name: 'qwen',
          sizeBytes: 5,
          family: 'qwen',
          parameterSize: '4B',
          quantization: 'Q4',
          capabilities: ['tools', 'thinking'],
          usableForChat: true,
          loaded: { contextLength: 16384, memoryBytes: 9_000 },
          ownedBySirus: true,
          profile: { callMode: 'native', tier: 'small', toolBudget: 8, stale: false },
        },
        {
          name: 'embed',
          sizeBytes: 1,
          family: null,
          parameterSize: null,
          quantization: null,
          capabilities: ['embedding'],
          usableForChat: false,
          loaded: null,
          ownedBySirus: false,
          profile: { callMode: 'weird', tier: 'x', toolBudget: 1, stale: false },
        },
      ],
    })
    const [chat, embed] = await t.client.models()
    expect(chat).toMatchObject({
      name: 'qwen',
      loaded: true,
      ownedBySirus: true,
      contextLength: 16384,
      loadedBytes: 9_000,
      capabilities: { tools: true, thinking: true, vision: false, embedding: false },
      profile: { callMode: 'native', tier: 'small', toolBudget: 8 },
    })
    expect(embed).toMatchObject({ name: 'embed', loaded: false, ownedBySirus: false })
    expect(embed?.family).toBeUndefined()
    expect(embed?.profile).toBeUndefined()
  })

  it('unloads a model through the core and says which', async () => {
    expect(await t.client.unloadModel('qwen')).toEqual({ unloaded: true, model: 'qwen' })
    expect(t.core.calls().filter((c) => c.method === 'unloadModel')).toEqual([
      { method: 'unloadModel', args: ['qwen'] },
    ])
  })

  it('answers 409 when the core refuses to unload, and 400 for a bad body', async () => {
    t.core.setUnloadError(
      new SirusError('validation', 'SIRUS did not load qwen, so it will not unload it.', {
        details: { conflict: true },
      }),
    )
    const refused = await t.client.unloadModel('qwen').catch((error: unknown) => error)
    expect(refused).toMatchObject({ status: 409, code: 'conflict' })
    expect((refused as Error).message).toContain('did not load')
    const bad = await t.request('/api/models/unload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: '' }),
    })
    expect(bad.status).toBe(400)
    const wrongMethod = await t.request('/api/models/unload')
    expect(wrongMethod.status).toBe(405)
  })

  it('lists projects with how many chats need the user', async () => {
    const a = await t.client.createSession({ projectId: 'p1' })
    await t.client.createSession({ projectId: 'p1' })
    const { turnId } = await t.client.startTurn(a.id, { text: 'hi' })
    await until(() => t.core.calls().length > 0)
    expect(await t.client.projects()).toEqual([
      { id: 'p1', name: 'p1', sessionCount: 2, needsYou: 0 },
    ])
    t.core.emit({
      type: 'session',
      session: { ...(await t.core.sessions.get(a.id)).session, state: 'waiting_approval' },
    })
    t.core.finish(turnId)
  })

  it('filters sessions by project and returns a session with its events', async () => {
    const one = await t.client.createSession({ projectId: 'p1', title: 'One' })
    await t.client.createSession({ projectId: 'p2' })
    expect(await t.client.sessions()).toHaveLength(2)
    expect((await t.client.sessions('p1')).map((s) => s.id)).toEqual([one.id])
    expect(await t.client.session(one.id)).toEqual({ session: one, events: [] })
  })

  it('renames and moves a session', async () => {
    const made = await t.client.createSession({})
    expect(made).toMatchObject({ title: 'New chat', projectId: 'Inbox', state: 'idle' })
    const patched = await t.client.patchSession(made.id, { title: 'Renamed', projectId: 'p9' })
    expect(patched).toMatchObject({ title: 'Renamed', projectId: 'p9' })
  })
})

describe('deleting a session', () => {
  it('removes an idle session and answers 404 for an unknown one', async () => {
    const made = await t.client.createSession({})
    const keep = await t.client.createSession({})
    await t.client.deleteSession(made.id)
    expect((await t.client.sessions()).map((s) => s.id)).toEqual([keep.id])
    const error = await errorOf(t.client.deleteSession(made.id))
    expect(error.status).toBe(404)
  })

  it('refuses with 409 while a turn is running', async () => {
    const session = await t.client.createSession({})
    await t.client.startTurn(session.id, {
      text: 'hello',
      model: 'm',
      numCtx: 2048,
      callMode: 'json',
      skill: 'chat',
      orchestrator: true,
    })
    const error = await errorOf(t.client.deleteSession(session.id))
    expect(error.status).toBe(409)
    expect((await t.client.sessions()).map((s) => s.id)).toEqual([session.id])
  })

  it('needs the bearer token', async () => {
    const response = await fetch(`${t.base}/api/sessions/s1`, { method: 'DELETE' })
    expect(response.status).toBe(401)
  })
})

describe('turns', () => {
  it('starts a turn, answers at once and refuses a second with 409', async () => {
    const session = await t.client.createSession({})
    const { turnId } = await t.client.startTurn(session.id, {
      text: 'hello',
      model: 'm',
      numCtx: 2048,
      callMode: 'json',
      skill: 'chat',
      orchestrator: true,
    })
    expect(turnId).toMatch(/^t/)
    expect(t.core.calls()[0]).toEqual({
      method: 'startTurn',
      args: [
        session.id,
        {
          text: 'hello',
          orchestrator: true,
          model: 'm',
          numCtx: 2048,
          callMode: 'json',
          skill: 'chat',
        },
      ],
    })
    const second = await errorOf(t.client.startTurn(session.id, { text: 'again' }))
    expect(second).toMatchObject({ status: 409, code: 'conflict' })
    t.core.finish(turnId)
  })

  it('uses the orchestrator setting when the turn does not say, and the turn wins when it does', async () => {
    await t.client.putSettings({ ...DEFAULT_SETTINGS, orchestrator: true })
    const first = await t.client.createSession({})
    const started = await t.client.startTurn(first.id, { text: 'one' })
    expect(t.core.calls().at(-1)?.args[1]).toMatchObject({ orchestrator: true })
    t.core.finish(started.turnId)
    const second = await t.client.createSession({})
    const other = await t.client.startTurn(second.id, { text: 'two', orchestrator: false })
    expect(t.core.calls().at(-1)?.args[1]).toMatchObject({ orchestrator: false })
    t.core.finish(other.turnId)
  })

  it('returns 404 for an unknown session and unknown turns', async () => {
    expect(await errorOf(t.client.session('nope'))).toMatchObject({ status: 404 })
    expect(await errorOf(t.client.startTurn('nope', { text: 'x' }))).toMatchObject({ status: 404 })
    expect(await errorOf(t.client.cancel('t404'))).toMatchObject({ status: 404 })
    expect(await errorOf(t.client.steer('t404', 'x'))).toMatchObject({ status: 404 })
  })

  it('passes answer, steer and cancel through to the core', async () => {
    const session = await t.client.createSession({})
    const { turnId } = await t.client.startTurn(session.id, { text: 'go' })
    expect(await t.client.steer(turnId, 'left')).toEqual({ accepted: true })
    expect(
      await t.client.answer(turnId, {
        askId: 'a1',
        kind: 'approval',
        decision: 'partial',
        itemIds: ['i1'],
      }),
    ).toEqual({ accepted: true })
    await t.client.answer(turnId, { askId: 'q1', kind: 'question', choice: 'c', text: '' })
    expect(await t.client.cancel(turnId)).toEqual({ accepted: true })
    expect(t.core.calls().slice(1)).toEqual([
      { method: 'steer', args: [turnId, 'left'] },
      {
        method: 'answer',
        args: [turnId, { kind: 'approval', askId: 'a1', decision: 'partial', itemIds: ['i1'] }],
      },
      { method: 'answer', args: [turnId, { kind: 'question', askId: 'q1', choice: 'c' }] },
      { method: 'cancel', args: [turnId] },
    ])
    expect((await t.client.sessions())[0]?.state).toBe('idle')
  })

  it('reports answers the core could not accept', async () => {
    t.core.setAnswerResult({
      accepted: false,
      reason: 'confirm',
      confirmation: {
        askId: 'a.confirm',
        question: { id: 'a.confirm', prompt: 'Did you mean yes?', choices: [] },
      },
    })
    const body = { askId: 'a', kind: 'approval', text: 'only these' } as const
    expect(await errorOf(t.client.answer('t1', body))).toMatchObject({
      status: 409,
      code: 'confirmation_needed',
      message: 'Did you mean yes?',
    })
    t.core.setAnswerResult({ accepted: false, reason: 'unclear', message: 'Say yes or no.' })
    expect(await errorOf(t.client.answer('t1', body))).toMatchObject({
      status: 422,
      code: 'answer_unclear',
    })
    t.core.setAnswerResult({ accepted: false, reason: 'declined', message: 'Nothing approved.' })
    expect(await errorOf(t.client.answer('t1', body))).toMatchObject({
      status: 409,
      code: 'answer_declined',
    })
  })
})

describe('settings', () => {
  it('serves defaults, validates, persists and restricts the file to its owner', async () => {
    expect(await t.client.settings()).toEqual(DEFAULT_SETTINGS)
    const next = { ...DEFAULT_SETTINGS, orchestrator: true, workspaceRoots: ['/w'] }
    expect(await t.client.putSettings(next)).toEqual(next)
    expect(await t.client.settings()).toEqual(next)
    expect(SettingsSchema.parse(JSON.parse(await readFile(t.settingsPath, 'utf8')))).toEqual(next)
    expect((await stat(t.settingsPath)).mode & 0o777).toBe(0o600)
  })

  it('refuses invalid settings with a 400 naming the field', async () => {
    const response = await t.request(ROUTES.putSettings.path, {
      method: 'PUT',
      body: JSON.stringify({ ...DEFAULT_SETTINGS, shortcut: '' }),
      headers: { 'Content-Type': 'application/json' },
    })
    expect(response.status).toBe(400)
    const body = (await response.json()) as { error: { code: string; message: string } }
    expect(body.error.code).toBe('bad_request')
    expect(body.error.message).toContain('shortcut')
  })
})
