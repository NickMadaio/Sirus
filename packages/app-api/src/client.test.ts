import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppApiError, createAppClient } from './client.js'
import { FakeEventSource, fakeFetch, session, settings, startedEvent } from './fixtures.js'

const base = { baseUrl: 'http://127.0.0.1:9', token: 'tok' }

describe('createAppClient requests', () => {
  it('sends the bearer token and parses the response', async () => {
    const { fetch, calls } = fakeFetch(200, {
      ok: true,
      version: '1',
      runtime: { kind: 'ollama', url: 'u', reachable: true },
    })
    const health = await createAppClient({ ...base, fetch }).health()
    expect(health.ok).toBe(true)
    expect(calls[0]?.url).toBe('http://127.0.0.1:9/api/health')
    expect(calls[0]?.init.method).toBe('GET')
    expect(calls[0]?.init.headers).toMatchObject({ Authorization: 'Bearer tok' })
    expect(calls[0]?.init.body).toBeUndefined()
  })

  it('adds the project filter to the sessions query', async () => {
    const { fetch, calls } = fakeFetch(200, [session])
    await createAppClient({ ...base, fetch }).sessions('p 1')
    expect(calls[0]?.url).toBe('http://127.0.0.1:9/api/sessions?project=p+1')
  })

  it('leaves the query off when no project is given', async () => {
    const { fetch, calls } = fakeFetch(200, [])
    await createAppClient({ ...base, fetch }).sessions()
    expect(calls[0]?.url).toBe('http://127.0.0.1:9/api/sessions')
  })

  it('posts JSON bodies with a content type and encodes path params', async () => {
    const { fetch, calls } = fakeFetch(200, { turnId: 't1' })
    const result = await createAppClient({ ...base, fetch }).startTurn('a/b', {
      text: 'hi',
      skill: 'code',
    })
    expect(result.turnId).toBe('t1')
    expect(calls[0]?.url).toBe('http://127.0.0.1:9/api/sessions/a%2Fb/turns')
    expect(calls[0]?.init.headers).toMatchObject({ 'Content-Type': 'application/json' })
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ text: 'hi', skill: 'code' })
  })

  it('refuses an invalid request body before sending', async () => {
    const { fetch, calls } = fakeFetch(200, {})
    await expect(createAppClient({ ...base, fetch }).startTurn('s', { text: '' })).rejects.toThrow()
    expect(calls).toHaveLength(0)
  })

  it('covers the remaining endpoints', async () => {
    const accepted = { accepted: true }
    const { fetch, calls } = fakeFetch(200, accepted)
    const client = createAppClient({ ...base, fetch })
    await client.answer('t1', { askId: 'a', kind: 'approval', decision: 'deny_all' })
    await client.answer('t1', { askId: 'q', kind: 'question', choice: 'c' })
    await client.cancel('t1')
    await client.steer('t1', 'go left')
    expect(
      calls.map((call) => `${call.init.method ?? ''} ${call.url.replace(base.baseUrl, '')}`),
    ).toEqual([
      'POST /api/turns/t1/answer',
      'POST /api/turns/t1/answer',
      'POST /api/turns/t1/cancel',
      'POST /api/turns/t1/steer',
    ])
  })

  it('reads and writes settings, sessions, projects and models', async () => {
    const one = fakeFetch(200, settings)
    const client = createAppClient({ ...base, fetch: one.fetch })
    expect((await client.settings()).shortcut).toBe('Control+Option+Space')
    expect((await client.putSettings({ ...settings, orchestrator: true })).runtime.kind).toBe(
      'ollama',
    )
    expect(one.calls[1]?.init.method).toBe('PUT')
    await client.patchSettings({ orchestrator: false })
    expect(one.calls[2]?.init.method).toBe('PATCH')
    expect(one.calls[2]?.init.body).toBe(JSON.stringify({ orchestrator: false }))

    const sessionFetch = fakeFetch(200, session)
    const sessions = createAppClient({ ...base, fetch: sessionFetch.fetch })
    await sessions.createSession()
    await sessions.createSession({ title: 'x' })
    await sessions.patchSession('s1', { projectId: 'p2' })
    expect(sessionFetch.calls.map((c) => c.init.method)).toEqual(['POST', 'POST', 'PATCH'])

    expect(await createAppClient({ ...base, fetch: fakeFetch(200, []).fetch }).projects()).toEqual(
      [],
    )
    expect(await createAppClient({ ...base, fetch: fakeFetch(200, []).fetch }).models()).toEqual([])
    const detail = await createAppClient({
      ...base,
      fetch: fakeFetch(200, { session, events: [startedEvent] }).fetch,
    }).session('s1')
    expect(detail.events).toHaveLength(1)
  })
})

const project = {
  id: 'proj_1',
  name: 'Site',
  sessionCount: 0,
  needsYou: 0,
  folder: '/h/SIRUS/Site',
  kind: 'folder' as const,
}

describe('createAppClient projects', () => {
  it('creates, renames and removes a project with the right verbs, paths and bodies', async () => {
    const made = fakeFetch(200, project)
    const client = createAppClient({ ...base, fetch: made.fetch })
    expect(await client.createProject({ mode: 'create', name: 'Site' })).toEqual(project)
    await client.createProject({ mode: 'select', folder: '/h/repo' })
    await client.renameProject('proj 1', 'New')
    const removed = fakeFetch(200, { accepted: true })
    await createAppClient({ ...base, fetch: removed.fetch }).removeProject('proj 1')
    const line = (c: { url: string; init: RequestInit }) =>
      `${c.init.method ?? ''} ${c.url.replace(base.baseUrl, '')} ${typeof c.init.body === 'string' ? c.init.body : ''}`
    expect(made.calls.map(line)).toEqual([
      'POST /api/projects {"mode":"create","name":"Site"}',
      'POST /api/projects {"mode":"select","folder":"/h/repo"}',
      'PATCH /api/projects/proj%201 {"name":"New"}',
    ])
    expect(removed.calls.map(line)).toEqual(['DELETE /api/projects/proj%201 '])
  })

  it('refuses a malformed body before sending it', async () => {
    const { fetch, calls } = fakeFetch(200, project)
    const client = createAppClient({ ...base, fetch })
    await expect(
      client.createProject({ mode: 'select' } as unknown as Parameters<
        typeof client.createProject
      >[0]),
    ).rejects.toThrow()
    expect(calls).toEqual([])
  })

  it('wires the project stream handlers', () => {
    FakeEventSource.instances = []
    const onProjectChanged = vi.fn()
    const onProjectRemoved = vi.fn()
    createAppClient({ ...base, EventSourceImpl: FakeEventSource }).stream(vi.fn(), vi.fn(), {
      onProjectChanged,
      onProjectRemoved,
    })
    const source = FakeEventSource.instances[0]
    source?.emit('project-changed', JSON.stringify(project))
    source?.emit('project-removed', JSON.stringify({ projectId: 'proj_1' }))
    expect(onProjectChanged).toHaveBeenCalledWith(project)
    expect(onProjectRemoved).toHaveBeenCalledWith('proj_1')
  })
})

describe('createAppClient errors', () => {
  it('maps the error body to AppApiError', async () => {
    const { fetch } = fakeFetch(409, { error: { code: 'turn_running', message: 'busy' } })
    const error = await createAppClient({ ...base, fetch })
      .startTurn('s', { text: 'x' })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AppApiError)
    expect(error).toMatchObject({ code: 'turn_running', message: 'busy', status: 409 })
  })

  it('falls back to a generic error for an unreadable body', async () => {
    const { fetch } = fakeFetch(500, 'oops')
    await expect(createAppClient({ ...base, fetch }).health()).rejects.toMatchObject({
      code: 'http_error',
      status: 500,
    })
  })

  it('reports a reply that breaks the contract', async () => {
    const { fetch } = fakeFetch(200, { nope: true })
    await expect(createAppClient({ ...base, fetch }).health()).rejects.toMatchObject({
      code: 'invalid_response',
    })
    const garbled = fakeFetch(200, 'not json')
    await expect(createAppClient({ ...base, fetch: garbled.fetch }).health()).rejects.toMatchObject(
      {
        code: 'invalid_response',
      },
    )
  })

  it('reports network failures', async () => {
    const failing = vi.fn(() => Promise.reject(new Error('refused'))) as unknown as typeof fetch
    await expect(createAppClient({ ...base, fetch: failing }).health()).rejects.toMatchObject({
      code: 'network',
      status: 0,
    })
    const odd = vi.fn(() => Promise.reject('x')) as unknown as typeof fetch // eslint-disable-line @typescript-eslint/prefer-promise-reject-errors
    await expect(createAppClient({ ...base, fetch: odd }).health()).rejects.toThrow(/unknown error/)
  })

  it('uses the global fetch when none is given', async () => {
    const { fetch } = fakeFetch(200, [])
    vi.stubGlobal('fetch', fetch)
    expect(await createAppClient(base).models()).toEqual([])
    vi.unstubAllGlobals()
  })
})

describe('client.stream', () => {
  beforeEach(() => {
    FakeEventSource.instances = []
  })

  it('opens the stream with the token in the query', () => {
    const client = createAppClient({ ...base, EventSourceImpl: FakeEventSource })
    const close = client.stream(vi.fn(), vi.fn())
    expect(FakeEventSource.instances[0]?.url).toBe('http://127.0.0.1:9/api/stream?token=tok')
    close()
  })

  it('throws a clear error when no EventSource exists', () => {
    vi.stubGlobal('EventSource', undefined)
    expect(() => createAppClient(base).stream(vi.fn(), vi.fn())).toThrow(/EventSource/)
    vi.unstubAllGlobals()
  })
})

describe('deleteSession', () => {
  it('sends DELETE to the session path and returns nothing', async () => {
    const { fetch, calls } = fakeFetch(200, { accepted: true })
    const client = createAppClient({ ...base, fetch })
    await client.deleteSession('s 1')
    expect(calls[0]?.init.method).toBe('DELETE')
    expect(calls[0]?.url).toBe(`${base.baseUrl}/api/sessions/s%201`)
  })
})

describe('createAppClient skills', () => {
  const info = {
    name: 'weekly-review',
    description: 'Summarize the week.',
    source: 'global' as const,
    folder: '/h/SIRUS/Skills/weekly-review',
    enabled: true,
    trusted: true,
  }

  it('lists skills, with the project filter when given', async () => {
    const body = {
      globalDir: '/h/SIRUS/Skills',
      skills: [info, { ...info, name: 'bad', problems: ['no'] }],
    }
    const { fetch, calls } = fakeFetch(200, body)
    const client = createAppClient({ ...base, fetch })
    const listed = await client.skills()
    expect(listed.globalDir).toBe('/h/SIRUS/Skills')
    expect(listed.skills).toHaveLength(2)
    await client.skills('proj 1')
    expect(calls.map((c) => c.url.replace(base.baseUrl, ''))).toEqual([
      '/api/skills',
      '/api/skills?projectId=proj+1',
    ])
  })

  it('refuses the old bare-list reply and a skill without trusted', async () => {
    const old = createAppClient({ ...base, fetch: fakeFetch(200, [info]).fetch })
    await expect(old.skills()).rejects.toThrow()
    const untyped = { ...info, trusted: undefined }
    const missing = createAppClient({
      ...base,
      fetch: fakeFetch(200, { globalDir: '/g', skills: [untyped] }).fetch,
    })
    await expect(missing.skills()).rejects.toThrow()
  })

  it('creates a skill and refuses a bad name before sending', async () => {
    const { fetch, calls } = fakeFetch(200, info)
    const client = createAppClient({ ...base, fetch })
    expect(await client.createSkill({ name: 'weekly-review', description: 'd' })).toEqual(info)
    expect(calls[0]?.init.method).toBe('POST')
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({
      name: 'weekly-review',
      description: 'd',
    })
    await expect(client.createSkill({ name: 'Bad Name', description: 'd' })).rejects.toThrow()
    expect(calls).toHaveLength(1)
  })

  it('sends userSkill with a turn', async () => {
    const { fetch, calls } = fakeFetch(200, { turnId: 't1' })
    await createAppClient({ ...base, fetch }).startTurn('s', { text: 'hi', userSkill: 'a' })
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ text: 'hi', userSkill: 'a' })
  })
})
