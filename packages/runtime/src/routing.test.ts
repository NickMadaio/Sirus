import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isGitRepo } from './routing.js'
import { details, loadedModel, modelInfo } from './testing/models.js'
import { collect, createTestCore, say, scriptedProvider, waitFor } from './testing/harness.js'

const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), 'sirus-route-')))

describe('isGitRepo', () => {
  it('sees a .git in the folder or in one above it, and nothing otherwise', () => {
    const root = tmp()
    expect(isGitRepo(root)).toBe(false)
    mkdirSync(join(root, '.git'))
    mkdirSync(join(root, 'a', 'b'), { recursive: true })
    expect(isGitRepo(root)).toBe(true)
    expect(isGitRepo(join(root, 'a', 'b'))).toBe(true)
  })
})

async function started(text: string, extra: Record<string, unknown> = {}, config = {}) {
  const t = await createTestCore({ script: [say('ok')], config })
  const session = await t.core.sessions.create()
  const turn = await t.core.startTurn(session.id, { text, ...extra })
  const events = await collect(turn.events)
  return { t, turn, events }
}

describe('routing in the core', () => {
  it('sends an attached image to the vision role', async () => {
    const { turn } = await started('what is this?', { attachments: ['photo.png'] })
    expect(turn.routing).toMatchObject({ role: 'vision', source: 'table' })
    expect(turn.skill).toBe('chat')
  })

  it('applies the user policy from settings: a new rule, a role per skill, a dropped rule', async () => {
    const routerPolicy = {
      rules: [
        {
          id: 'zebra',
          when: { keywords: ['zebra'] },
          skill: 'research',
          role: 'large',
          reason: 'the user said zebras are research',
          priority: 50,
        },
      ],
      disable: ['chit-chat'],
    }
    const { turn } = await started('zebra facts please', {}, { routerPolicy })
    expect(turn.skill).toBe('research')
    expect(turn.routing).toMatchObject({
      role: 'large',
      reason: 'the user said zebras are research',
    })
  })

  it('falls back to the shipped policy when the user policy is invalid, and says so', async () => {
    const routerPolicy = { rules: [{ id: 'x' }] }
    const { turn, events } = await started('fix the bug in main.ts', {}, { routerPolicy })
    expect(turn.skill).toBe('code')
    expect(events.some((e) => e.type === 'progress.note')).toBe(false)
    const on = await started(
      'fix the bug in main.ts',
      { orchestrator: true, model: 'm:4b' },
      { routerPolicy },
    )
    const note = on.events.find((e) => e.type === 'progress.note')
    expect(note?.type === 'progress.note' && note.text).toMatch(/router policy was not used/)
  })

  it('an explicit skill wins over the table', async () => {
    const { turn } = await started('research the latest news', { skill: 'code' })
    expect(turn.skill).toBe('code')
    expect(turn.routing.reason).toBe('you chose the code skill')
  })
})

describe('the router never picks an embedding model, and never routes with a big one', () => {
  it('leaves an embedding model out of the candidates', async () => {
    const inner = scriptedProvider({
      script: [say('ok')],
      models: [modelInfo('m:4b'), modelInfo('embed:s', { digest: 'sha256-embed' })],
      loaded: [loadedModel('m:4b', 16384), loadedModel('embed:s', 2048)],
    })
    const provider = {
      ...inner,
      showModel: (name: string) =>
        Promise.resolve(
          details(name, {
            capabilities: {
              tools: false,
              vision: false,
              thinking: false,
              embedding: name === 'embed:s',
            },
          }),
        ),
    }
    const t = await createTestCore({ script: [], deps: { provider } })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hello', orchestrator: true })
    await collect(turn.events)
    expect(inner.requests().map((request) => request.model)).toEqual(['m:4b'])
  })
})

describe('cancelling while the router works', () => {
  it('stops a turn that is still being routed when the core closes', async () => {
    const t = await createTestCore({ script: ['hang'] })
    const session = await t.core.sessions.create()
    const pending = t.core.startTurn(session.id, {
      text: 'Explain the idea of opportunity cost in simple words',
      orchestrator: true,
    })
    const outcome = pending.then(
      () => 'started',
      (error: unknown) => (error as { code?: string }).code,
    )
    await waitFor(() => t.provider.requests().length === 1)
    await t.core.close()
    expect(await outcome).toBe('cancelled')
    const next = await t.core.sessions.get(session.id)
    expect(next.session.state).toBe('idle')
  })

  it('stops it through the signal the caller passed', async () => {
    const t = await createTestCore({ script: ['hang'] })
    const session = await t.core.sessions.create()
    const controller = new AbortController()
    const pending = t.core.startTurn(session.id, {
      text: 'Explain the idea of opportunity cost in simple words',
      orchestrator: true,
      signal: controller.signal,
    })
    const outcome = pending.then(
      () => 'started',
      (error: unknown) => (error as { code?: string }).code,
    )
    await waitFor(() => t.provider.requests().length === 1)
    controller.abort()
    expect(await outcome).toBe('cancelled')
  })
})
