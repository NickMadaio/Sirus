import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SessionSummary, TurnEnvelope } from '@sirus/app-api'
import { startTestServer, tick, until, type TestServer } from './testing/harness.js'

let t: TestServer
beforeEach(async () => {
  t = await startTestServer({ heartbeatMs: 30 })
})
afterEach(async () => {
  await t.stop()
})

describe('GET /api/stream', () => {
  it('sends turn events in order and session changes, through the real client', async () => {
    const turns: TurnEnvelope[] = []
    const sessions: SessionSummary[] = []
    const close = t.client.stream(
      (envelope) => turns.push(envelope),
      (session) => sessions.push(session),
    )
    await until(() => t.core.subscriberCount() === 1)
    const session = await t.client.createSession({})
    const { turnId } = await t.client.startTurn(session.id, { text: 'hi' })
    await until(() => turns.length >= 2)
    t.core.finish(turnId)
    await until(() => turns.length >= 3 && sessions.some((s) => s.state === 'idle'))
    expect(turns.map((envelope) => envelope.event.type)).toEqual([
      'turn.started',
      'progress.note',
      'turn.state',
    ])
    expect(turns.map((envelope) => envelope.event.seq)).toEqual([0, 1, 2])
    expect(turns.every((envelope) => envelope.sessionId === session.id)).toBe(true)
    expect(sessions.map((s) => s.state)).toContain('working')
    close()
    await until(() => t.core.subscriberCount() === 0)
  })

  it('tells every stream when a project is made, renamed and removed', async () => {
    const changed: string[] = []
    const removed: string[] = []
    const close = t.client.stream(
      () => undefined,
      () => undefined,
      {
        onProjectChanged: (project) => changed.push(`${project.name}:${project.kind}`),
        onProjectRemoved: (id) => removed.push(id),
      },
    )
    await until(() => t.core.subscriberCount() === 1)
    const made = await t.client.createProject({ mode: 'create', name: 'Site' })
    await t.client.renameProject(made.id, 'Website')
    await t.client.removeProject(made.id)
    await until(() => changed.length === 2 && removed.length === 1)
    expect(changed).toEqual(['Site:folder', 'Website:folder'])
    expect(removed).toEqual([made.id])
    close()
  })

  it('sends project frames in the order the changes happened, even when a lookup is slow', async () => {
    const order: string[] = []
    const close = t.client.stream(
      () => undefined,
      () => undefined,
      {
        onProjectChanged: (project) => order.push(`changed:${project.id}`),
        onProjectRemoved: (id) => order.push(`removed:${id}`),
      },
    )
    await until(() => t.core.subscriberCount() === 1)
    const made = await t.client.createProject({ mode: 'create', name: 'Slow' })
    await until(() => order.length === 1)
    const original = t.core.sessions.list.bind(t.core.sessions)
    Object.assign(t.core.sessions, {
      list: async (projectId?: string) => {
        await tick(60)
        return original(projectId)
      },
    })
    const [, project] = await t.core.projects.list()
    if (project === undefined) throw new Error('no project')
    t.core.emit({ type: 'project', project })
    t.core.emit({ type: 'project.removed', projectId: made.id })
    await until(() => order.length === 3)
    expect(order).toEqual([`changed:${made.id}`, `changed:${made.id}`, `removed:${made.id}`])
    close()
  })

  it('tells every stream when a session is removed', async () => {
    const removed: string[] = []
    const close = t.client.stream(
      () => undefined,
      () => undefined,
      { onSessionRemoved: (id) => removed.push(id) },
    )
    await until(() => t.core.subscriberCount() === 1)
    t.core.emit({ type: 'session.removed', sessionId: 's9' })
    await until(() => removed.length === 1)
    expect(removed).toEqual(['s9'])
    close()
  })

  it('frames events with ids, names and heartbeats', async () => {
    const response = await fetch(`${t.base}/api/stream?token=${t.token}`)
    const reader = response.body?.getReader()
    const decoder = new TextDecoder()
    let text = ''
    const session = await t.client.createSession({})
    await t.client.startTurn(session.id, { text: 'hi' })
    const end = Date.now() + 2000
    while (Date.now() < end && !(text.includes('progress.note') && text.includes(': heartbeat'))) {
      const chunk = await reader?.read()
      if (chunk?.value !== undefined) text += decoder.decode(chunk.value as Uint8Array)
    }
    await reader?.cancel()
    expect(text).toContain(': connected')
    expect(text).toContain(': heartbeat')
    expect(text).toMatch(new RegExp(`event: turn\\nid: ${session.id}:t\\d+:0\\ndata: `))
    expect(text).toContain('event: session\ndata: ')
    expect(text).not.toContain(t.token)
  })

  it('unsubscribes when the client goes away and ends streams on close', async () => {
    const first = await fetch(`${t.base}/api/stream?token=${t.token}`)
    await fetch(`${t.base}/api/stream?token=${t.token}`)
    await until(() => t.core.subscriberCount() === 2)
    await first.body?.cancel()
    await until(() => t.core.subscriberCount() === 1)
    await t.server.close()
    await until(() => t.core.subscriberCount() === 0)
  })

  it('drops a client that never reads instead of buffering without bound', async () => {
    const response = await fetch(`${t.base}/api/stream?token=${t.token}`)
    await until(() => t.core.subscriberCount() === 1)
    const event = { turnId: 't', seq: 0, ts: 'x', type: 'progress.note', text: 'y'.repeat(60_000) }
    for (let index = 0; index < 2_500; index += 1) {
      t.core.emit({ type: 'turn', sessionId: 's', event } as never)
    }
    await until(() => t.core.subscriberCount() === 0)
    await response.body?.cancel().catch(() => undefined)
    await tick(10)
  })

  it('close() is safe to call twice', async () => {
    await t.server.close()
    await t.server.close()
  })
})
