import { readdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadedModel, modelInfo } from './testing/models.js'
import { call, collect, createTestCore, finalOf, say, waitFor } from './testing/harness.js'
import { LoadRefusedError } from './target.js'
import { routeSkill } from './skills.js'
import type { CoreEvent } from './turn-types.js'

describe('startTurn', () => {
  it('runs a chat turn, saves events and history, and fans events out', async () => {
    const t = await createTestCore({ script: [say('Hello!'), say('You said hi.')] })
    const heard: CoreEvent[] = []
    const off = t.core.subscribe((e) => {
      heard.push(e)
    })
    const work = await t.core.projects.create({ mode: 'create', name: 'Work' })
    const session = await t.core.sessions.create({ projectId: work.id })
    const first = await t.core.startTurn(session.id, { text: 'hi there' })
    expect(first).toMatchObject({
      skill: 'chat',
      callMode: 'native',
      numCtx: 16384,
      measured: true,
    })
    const events = await collect(first.events)
    await first.done
    expect(finalOf(events).summary).toBe('Hello!')
    // Streamed words reach subscribers only; they are not part of the saved turn.
    const turns = heard.filter((e) => e.type === 'turn')
    expect(turns.filter((e) => e.event.type !== 'answer.delta')).toHaveLength(events.length)
    expect(turns.some((e) => e.event.type === 'answer.delta')).toBe(true)
    expect(heard.some((e) => e.type === 'session')).toBe(true)
    off()
    const second = await t.core.startTurn(session.id, { text: 'what did I say?' })
    await collect(second.events)
    const roles = (t.provider.requests()[1]?.messages ?? []).map((m) => `${m.role}:${m.content}`)
    expect(roles).toContain('user:hi there')
    expect(roles).toContain('assistant:Hello!')
    const saved = await t.core.sessions.get(session.id)
    expect(saved.session).toMatchObject({ title: 'hi there', projectId: work.id, state: 'idle' })
    expect(saved.session.turnIds).toHaveLength(2)
    expect(saved.events.filter((e) => e.type === 'final')).toHaveLength(2)
    expect(await t.core.sessions.listProjects()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: work.id, name: 'Work', kind: 'folder', sessionCount: 1 }),
      ]),
    )
  })

  it('allows one running turn per session', async () => {
    const t = await createTestCore({ script: ['hang', say('later')] })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'wait' })
    await expect(t.core.startTurn(session.id, { text: 'again' })).rejects.toMatchObject({
      code: 'validation',
    })
    expect((await t.core.sessions.list())[0]?.state).toBe('working')
    t.core.cancel(turn.turnId)
    const events = await collect(turn.events)
    expect(finalOf(events).ending).toBe('cancelled')
    expect(() => {
      t.core.cancel(turn.turnId)
    }).toThrow()
    const next = await t.core.startTurn(session.id, { text: 'again' })
    await collect(next.events)
  })

  it('steers a running turn through the inbox', async () => {
    const t = await createTestCore({
      script: [call('a', 'get_time', {}), say('ok')],
    })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'what time is it' })
    t.core.steer(turn.turnId, 'answer in French')
    await collect(turn.events)
    const second = t.provider.requests()[1]?.messages.map((m) => m.content) ?? []
    expect(second).toContain('answer in French')
  })

  it('refuses a cold load unless allowed, and never sends a request', async () => {
    const t = await createTestCore({ script: [say('x')], loaded: [] })
    const session = await t.core.sessions.create()
    await expect(
      t.core.startTurn(session.id, { text: 'hi', model: 'm:4b' }),
    ).rejects.toBeInstanceOf(LoadRefusedError)
    expect(t.provider.requests()).toHaveLength(0)
    const allowed = await createTestCore({
      script: [say('x')],
      loaded: [],
      config: { allowColdLoad: true },
    })
    const s2 = await allowed.core.sessions.create()
    const turn = await allowed.core.startTurn(s2.id, { text: 'hi', model: 'm:4b' })
    expect(turn.notice).toContain('Loading m:4b')
    await collect(turn.events)
    expect(allowed.provider.requests()[0]?.keepAlive).toBe(1800)
  })

  it('names the choice problems: unknown model, nothing loaded (runtime that cannot load), default model', async () => {
    const t = await createTestCore({ script: [], loaded: [] })
    const s = await t.core.sessions.create()
    await expect(t.core.startTurn(s.id, { text: 'hi' })).rejects.toMatchObject({
      code: 'model_not_found',
    })
    await expect(t.core.startTurn(s.id, { text: 'hi', model: 'nope' })).rejects.toThrow(
      'Model "nope" is not installed. Installed: m:4b',
    )
    const d = await createTestCore({
      script: [say('ok')],
      models: [modelInfo('m:4b')],
      loaded: [loadedModel('m:4b', 8192)],
      config: { defaultModel: 'm:4b' },
    })
    const ds = await d.core.sessions.create()
    const turn = await d.core.startTurn(ds.id, { text: 'hi' })
    expect(turn.numCtx).toBe(8192)
    await collect(turn.events)
  })

  it('picks the tool set by skill', async () => {
    const t = await createTestCore({ script: [say('a'), say('b'), say('c')] })
    const s = await t.core.sessions.create()
    for (const skill of ['chat', 'code', 'research'] as const) {
      await collect((await t.core.startTurn(s.id, { text: 'x', skill })).events)
    }
    const names = t.provider.requests().map((r) => (r.tools ?? []).map((tool) => tool.name))
    // The clock, web search and page reading, then the read-only awareness set; no brain and no screen viewing here.
    // The awareness tools exist only on macOS; elsewhere chat has the clock and the web.
    const awareness =
      process.platform === 'darwin'
        ? ['front_app', 'running_apps', 'system_status', 'find_files']
        : []
    expect(names[0]).toEqual(['get_time', 'web_search', 'read_page', ...awareness])
    expect(names[1]).toContain('edit_file')
    expect(names[2]).toContain('web_search')
    expect(t.provider.requests()[1]?.messages[0]?.content).toContain('working on code')
  })

  it('routes auto by keywords', () => {
    expect(routeSkill('research the latest news on x')).toBe('research')
    expect(routeSkill('fix the bug in main.ts')).toBe('code')
    expect(routeSkill('tell me a joke')).toBe('chat')
  })
})

describe('answers', () => {
  async function waiting() {
    const t = await createTestCore({
      script: [call('d1', 'delete_paths', { paths: ['a.txt', 'b.txt'] }), say('done')],
    })
    await writeFile(join(t.workspace, 'a.txt'), 'a')
    await writeFile(join(t.workspace, 'b.txt'), 'b')
    const s = await t.core.sessions.create()
    const turn = await t.core.startTurn(s.id, { text: 'delete', skill: 'code' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const ask = t.core.pendingAsk(turn.turnId)
    const request = ask?.kind === 'approval' ? ask.request : undefined
    if (request === undefined) throw new Error('no card')
    return { t, turn, request }
  }

  it('rejects wrong ids, unclear text and answers to nothing', async () => {
    const { t, turn, request } = await waiting()
    await expect(
      t.core.answer(turn.turnId, { kind: 'approval', askId: 'x', decision: 'approve_all' }),
    ).rejects.toThrow()
    await expect(
      t.core.answer(turn.turnId, {
        kind: 'approval',
        askId: request.id,
        decision: 'partial',
        itemIds: ['zzz'],
      }),
    ).rejects.toThrow('unknown items')
    expect(
      await t.core.answer(turn.turnId, {
        kind: 'approval',
        askId: request.id,
        text: 'purple monkey',
      }),
    ).toMatchObject({ accepted: false, reason: 'unclear' })
    await t.core.answer(turn.turnId, {
      kind: 'approval',
      askId: request.id,
      decision: 'approve_all',
    })
    await collect(turn.events)
    await expect(
      t.core.answer(turn.turnId, { kind: 'approval', askId: request.id, decision: 'approve_all' }),
    ).rejects.toThrow('not waiting')
  })

  it('applies a partial button answer by item ids', async () => {
    const { t, turn, request } = await waiting()
    const first = request.items[0]?.id ?? ''
    await t.core.answer(turn.turnId, {
      kind: 'approval',
      askId: request.id,
      decision: 'partial',
      itemIds: [first],
    })
    const events = await collect(turn.events)
    const verdict = events.find((e) => e.type === 'approval.verdict')
    expect(verdict).toMatchObject({ verdict: { decision: 'partial' } })
  })
})

describe('model, health and sessions', () => {
  it('reports models, health, and renames and moves sessions', async () => {
    const t = await createTestCore({ script: [] })
    const report = await t.core.models()
    expect(report.models[0]).toMatchObject({
      name: 'm:4b',
      loaded: { contextLength: 16384 },
      profile: { callMode: 'native' },
    })
    expect(await t.core.health()).toMatchObject({
      ok: true,
      runtime: { kind: 'ollama', reachable: true },
    })
    const down = await createTestCore({ script: [], unreachable: true })
    expect((await down.core.health()).ok).toBe(false)
    const s = await t.core.sessions.create()
    const home = await t.core.projects.create({ mode: 'create', name: 'Home' })
    const moved = await t.core.sessions.update(s.id, { title: 'Plans', projectId: home.id })
    expect(moved).toMatchObject({ title: 'Plans', projectId: home.id })
    expect(await t.core.sessions.list(home.id)).toHaveLength(1)
    await expect(t.core.sessions.update(s.id, { projectId: 'Typo' })).rejects.toThrow('No project')
    expect(await t.core.sessions.list('Nope')).toHaveLength(0)
    await expect(t.core.sessions.get('../etc')).rejects.toThrow('not a session id')
    await t.core.close()
  })
})

describe('deleting a session', () => {
  it('moves an idle session to the trash folder', async () => {
    const t = await createTestCore({ script: [say('ok')] })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hi' })
    await collect(turn.events)
    await turn.done
    await t.core.sessions.delete(session.id)
    expect(await t.core.sessions.list()).toEqual([])
    await expect(t.core.sessions.get(session.id)).rejects.toThrow('No session')
    const trash = join(t.dataDir, 'trash', 'sessions')
    expect(readdirSync(trash)).toHaveLength(1)
  })

  it('refuses while a turn is running, then allows it after the turn is cancelled', async () => {
    const t = await createTestCore({ script: ['hang'] })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'wait' })
    await expect(t.core.sessions.delete(session.id)).rejects.toMatchObject({
      code: 'validation',
      details: { conflict: true },
    })
    t.core.cancel(turn.turnId)
    await collect(turn.events)
    await turn.done
    await t.core.sessions.delete(session.id)
    expect(await t.core.sessions.list()).toEqual([])
  })

  it('refuses a turn that races the delete and leaves no events file behind', async () => {
    const t = await createTestCore({ script: [say('late')] })
    const session = await t.core.sessions.create()
    const deleting = t.core.sessions.delete(session.id)
    await expect(t.core.startTurn(session.id, { text: 'too late' })).rejects.toMatchObject({
      code: 'validation',
    })
    await deleting
    expect(readdirSync(join(t.dataDir, 'sessions'))).toEqual([])
    // The id is free again afterwards (it is gone, so the turn is refused for that reason).
    await expect(t.core.startTurn(session.id, { text: 'again' })).rejects.toThrow()
  })

  it('tells subscribers the session was removed', async () => {
    const t = await createTestCore({ script: [] })
    const heard: CoreEvent[] = []
    t.core.subscribe((e) => {
      heard.push(e)
    })
    const session = await t.core.sessions.create()
    await t.core.sessions.delete(session.id)
    expect(heard).toContainEqual({ type: 'session.removed', sessionId: session.id })
  })

  it('rejects an unsafe id', async () => {
    const t = await createTestCore({ script: [] })
    await expect(t.core.sessions.delete('../x')).rejects.toMatchObject({ code: 'validation' })
  })
})
