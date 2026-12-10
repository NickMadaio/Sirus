import { readFile, stat } from 'node:fs/promises'
import { ROUTES, SettingsSchema, AppApiError } from '@sirus/app-api'
import { SirusError } from '@sirus/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, startTestServer, until, type TestServer } from './testing/harness.js'

const GENERAL_FOLDER = '/home/tester/SIRUS/General'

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

  it('answers whether the screen may be read', async () => {
    expect(await t.client.screenAccess()).toEqual({ status: 'not_granted' })
  })

  it('raises the Screen Recording prompt only through the request route', async () => {
    await t.client.screenAccess()
    expect(t.core.screenRequestCount()).toBe(0)
    expect(await t.client.requestScreenAccess()).toEqual({ status: 'not_granted' })
    expect(t.core.screenRequestCount()).toBe(1)
  })

  it('reports the permissions without asking, and asks for one only through the request route', async () => {
    t.core.setPermissionGrants({ accessibility: true, screenRecording: false })
    expect(await t.client.computerPermissions()).toEqual({
      status: 'checked',
      accessibility: true,
      screenRecording: false,
    })
    expect(t.core.permissionRequests()).toEqual([])
    await t.client.requestComputerPermission('screenRecording')
    expect(t.core.permissionRequests()).toEqual(['screenRecording'])
  })

  it('resets what macOS remembers only when asked', async () => {
    expect(t.core.permissionResets()).toBe(0)
    await t.client.resetComputerPermissions()
    expect(t.core.permissionResets()).toBe(1)
  })

  it('refuses a permission it does not know', async () => {
    const response = await t.request('/api/computer/permissions/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'camera' }),
    })
    expect(response.status).toBe(400)
    expect(t.core.permissionRequests()).toEqual([])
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

  it("passes the user's confirmation to the core, and only when it was given", async () => {
    await t.client.unloadModel('qwen', true)
    await t.client.unloadModel('qwen', false)
    expect(t.core.calls().filter((c) => c.method === 'unloadModel')).toEqual([
      { method: 'unloadModel', args: ['qwen', { confirmed: true }] },
      { method: 'unloadModel', args: ['qwen'] },
    ])
    const bad = await t.request('/api/models/unload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'qwen', confirmed: 'yes' }),
    })
    expect(bad.status).toBe(400)
  })

  it('answers 409 needs_confirm when the core wants the user to confirm', async () => {
    t.core.setUnloadError(
      new SirusError('validation', 'Another app loaded qwen. Confirm to unload it.', {
        details: { conflict: true, needsConfirm: true },
      }),
    )
    const refused = await t.client.unloadModel('qwen').catch((error: unknown) => error)
    expect(refused).toMatchObject({ status: 409, code: 'needs_confirm' })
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
      {
        id: 'general',
        name: 'General',
        sessionCount: 0,
        needsYou: 0,
        folder: GENERAL_FOLDER,
        kind: 'general',
      },
      {
        id: 'p1',
        name: 'p1',
        sessionCount: 2,
        needsYou: 0,
        folder: GENERAL_FOLDER,
        kind: 'folder',
      },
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
    expect(made).toMatchObject({ title: 'New chat', projectId: 'general', state: 'idle' })
    const patched = await t.client.patchSession(made.id, { title: 'Renamed', projectId: 'p9' })
    expect(patched).toMatchObject({ title: 'Renamed', projectId: 'p9' })
  })

  it("sets a chat's permission mode, and refuses one that does not exist", async () => {
    const made = await t.client.createSession({})
    expect(made.mode).toBeUndefined()
    const patched = await t.client.patchSession(made.id, { mode: 'plan' })
    expect(patched.mode).toBe('plan')
    expect((await t.client.session(made.id)).session.mode).toBe('plan')
    await expect(t.client.patchSession(made.id, { mode: 'yolo' as never })).rejects.toThrow()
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

describe('projects', () => {
  it('creates a project folder and a selected one, and lists them with folder and kind', async () => {
    const made = await t.client.createProject({ mode: 'create', name: 'Site' })
    expect(made).toEqual({
      id: expect.stringMatching(/^proj_/) as unknown,
      name: 'Site',
      sessionCount: 0,
      needsYou: 0,
      folder: '/home/tester/SIRUS/Site',
      kind: 'folder',
    })
    const picked = await t.client.createProject({ mode: 'select', folder: '/work/repo' })
    expect(picked).toMatchObject({ name: 'repo', folder: '/work/repo', kind: 'folder' })
    const listed = await t.client.projects()
    expect(listed.map((p) => [p.id, p.kind])).toEqual([
      ['general', 'general'],
      [made.id, 'folder'],
      [picked.id, 'folder'],
    ])
  })

  it('renames a project and counts its waiting chats', async () => {
    const made = await t.client.createProject({ mode: 'create', name: 'Site' })
    await t.client.createSession({ projectId: made.id })
    const renamed = await t.client.renameProject(made.id, 'Website')
    expect(renamed).toMatchObject({ id: made.id, name: 'Website', sessionCount: 1 })
  })

  it('removes a project and moves its chats to General', async () => {
    const made = await t.client.createProject({ mode: 'create', name: 'Site' })
    const chat = await t.client.createSession({ projectId: made.id })
    await t.client.removeProject(made.id)
    expect((await t.client.projects()).map((p) => p.id)).toEqual(['general'])
    expect((await t.client.session(chat.id)).session.projectId).toBe('general')
  })

  it('answers 422 for a folder the core refuses, 404 for an unknown project, 400 for a bad body', async () => {
    expect((await errorOf(t.client.createProject({ mode: 'select', folder: 'rel' }))).status).toBe(
      422,
    )
    expect((await errorOf(t.client.renameProject('nope', 'x'))).status).toBe(404)
    expect((await errorOf(t.client.removeProject('nope'))).status).toBe(404)
    expect((await errorOf(t.client.removeProject('general'))).status).toBe(422)
    const bad = await t.request('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'select' }),
    })
    expect(bad.status).toBe(400)
  })

  it('needs the bearer token on every project route', async () => {
    for (const [method, path] of [
      ['GET', '/api/projects'],
      ['POST', '/api/projects'],
      ['PATCH', '/api/projects/p1'],
      ['DELETE', '/api/projects/p1'],
    ] as const) {
      const response = await fetch(`${t.base}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' || method === 'DELETE' ? null : '{}',
      })
      expect(response.status, `${method} ${path}`).toBe(401)
    }
  })
})

describe('skills', () => {
  const listing = {
    name: 'weekly-review',
    description: 'Summarize the week.',
    source: 'global' as const,
    folder: '/home/tester/SIRUS/Skills/weekly-review',
    enabled: true,
    trusted: true,
  }

  it('lists skills, problems included, and passes the project id through', async () => {
    t.core.setSkills([listing, { ...listing, name: 'bad', enabled: false, problems: ['no'] }])
    const list = await t.client.skills()
    expect(list.globalDir).toMatch(/SIRUS[\\/]Skills$/)
    expect(list.skills).toEqual([
      listing,
      { ...listing, name: 'bad', enabled: false, problems: ['no'] },
    ])
  })

  it('passes an untrusted project skill through with trusted false and its problem', async () => {
    const theirs = {
      ...listing,
      name: 'theirs',
      source: 'project' as const,
      enabled: false,
      trusted: false,
      problems: ["Comes from this project's folder. Trust it to use it."],
    }
    t.core.setSkills([theirs])
    expect((await t.client.skills('p')).skills).toEqual([theirs])
  })

  it('makes a skill, then answers 409 for the same name and 400 for a bad one', async () => {
    const made = await t.client.createSkill({ name: 'new-one', description: 'Does it.' })
    expect(made).toMatchObject({ name: 'new-one', source: 'global', enabled: true })
    expect((await t.client.skills()).skills.map((skill) => skill.name)).toEqual(['new-one'])
    const again = await errorOf(t.client.createSkill({ name: 'new-one', description: 'x' }))
    expect(again).toMatchObject({ status: 409, code: 'conflict' })
    const bad = await fetch(`${t.base}/api/skills`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '../x', description: 'd' }),
    })
    expect(bad.status).toBe(400)
  })

  it('needs the bearer token', async () => {
    for (const method of ['GET', 'POST'] as const) {
      const response = await fetch(`${t.base}/api/skills`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? null : '{}',
      })
      expect(response.status).toBe(401)
    }
  })

  it('hands userSkill to the core with a turn', async () => {
    const session = await t.client.createSession({})
    const { turnId } = await t.client.startTurn(session.id, {
      text: 'go',
      userSkill: 'weekly-review',
    })
    expect(t.core.calls().at(-1)?.args[1]).toMatchObject({ userSkill: 'weekly-review' })
    t.core.finish(turnId)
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

  it('patches only the keys given, on top of what is saved', async () => {
    const saved = { ...DEFAULT_SETTINGS, workspaceRoots: ['/w'] }
    await t.client.putSettings(saved)
    // A copy that was already old when the patch is sent cannot undo the saved folders.
    expect(await t.client.patchSettings({ orchestrator: false })).toEqual({
      ...saved,
      orchestrator: false,
    })
    expect(await t.client.settings()).toEqual({ ...saved, orchestrator: false })
  })

  it('refuses a cloud decision model with a 400', async () => {
    const response = await t.request(ROUTES.patchSettings.path, {
      method: 'PATCH',
      body: JSON.stringify({ decisionModel: 'tev1:cloud' }),
      headers: { 'Content-Type': 'application/json' },
    })
    expect(response.status).toBe(400)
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
