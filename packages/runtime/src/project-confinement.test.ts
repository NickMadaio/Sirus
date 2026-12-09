import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Ask, ToolDefinition, ToolCall, TurnEvent, TurnInput } from '@sirus/contracts'
import { assemble } from './assemble.js'
import { SirusCoreConfigSchema } from './config.js'
import { scopeFor } from './project-scope.js'
import type { ProjectRecord } from './project-store.js'
import { call, collect, createTestCore, say, tempDir } from './testing/harness.js'

const approve: Ask = (request) =>
  Promise.resolve(
    request.kind === 'approval'
      ? {
          kind: 'verdict',
          verdict: {
            requestId: request.request.id,
            decision: 'approve_all',
            itemVerdicts: request.request.items.map((i) => ({ itemId: i.id, approved: true })),
            source: 'user',
          },
        }
      : { kind: 'answer', answer: { questionId: request.question.id, source: 'assumed' } },
  )

const resultOf = (events: readonly TurnEvent[], callId: string) =>
  events.find((e) => e.type === 'tool.result' && e.callId === callId)

/** A turn in a folder project that runs the scripted calls, approving every card. */
async function run(script: ReturnType<typeof call>[]) {
  const t = await createTestCore({ script: [...script, say('done')] })
  const project = await t.core.projects.create({
    mode: 'create',
    name: 'Site',
    parent: tempDir('parent'),
  })
  const session = await t.core.sessions.create({ projectId: project.id })
  const turn = await t.core.startTurn(session.id, { text: 'go', skill: 'code', ask: approve })
  const events = await collect(turn.events)
  await turn.done
  return { t, project, events }
}

describe('a folder project confines the turn to its folder', () => {
  it('refuses write_file outside the folder and allows it inside', async () => {
    const outside = tempDir('outside')
    const target = join(outside, 'x.txt')
    const { project, events } = await run([
      call('w1', 'write_file', { path: target, content: 'leak' }),
      call('w2', 'write_file', { path: 'inside.txt', content: 'ok' }),
    ])
    expect(existsSync(target)).toBe(false)
    expect(resultOf(events, 'w1')).toMatchObject({ status: 'denied' })
    expect(readFileSync(join(project.folder, 'inside.txt'), 'utf8')).toBe('ok')
    expect(resultOf(events, 'w2')).toMatchObject({ status: 'ok' })
  })

  it('refuses a relative path that climbs out', async () => {
    const { project, events } = await run([
      call('c1', 'write_file', { path: '../escape.txt', content: 'leak' }),
    ])
    expect(existsSync(join(project.folder, '..', 'escape.txt'))).toBe(false)
    expect(resultOf(events, 'c1')).toMatchObject({ status: 'denied' })
  })

  it('refuses edit_file and delete_paths outside, and allows them inside', async () => {
    const outside = tempDir('outside')
    const theirs = join(outside, 'theirs.txt')
    writeFileSync(theirs, 'keep me')
    const t = await createTestCore({
      script: [
        call('e1', 'edit_file', { path: theirs, edits: [{ search: 'keep', replace: 'lose' }] }),
        call('d1', 'delete_paths', { paths: [theirs] }),
        call('d2', 'delete_paths', { paths: ['mine.txt'] }),
        say('done'),
      ],
    })
    const project = await t.core.projects.create({
      mode: 'create',
      name: 'Site',
      parent: tempDir('parent'),
    })
    writeFileSync(join(project.folder, 'mine.txt'), 'mine')
    const session = await t.core.sessions.create({ projectId: project.id })
    const turn = await t.core.startTurn(session.id, { text: 'go', skill: 'code', ask: approve })
    const events = await collect(turn.events)
    expect(readFileSync(theirs, 'utf8')).toBe('keep me')
    expect(resultOf(events, 'e1')).toMatchObject({ status: 'denied' })
    expect(resultOf(events, 'd1')).toMatchObject({ status: 'denied' })
    expect(existsSync(join(project.folder, 'mine.txt'))).toBe(false)
    expect(resultOf(events, 'd2')).toMatchObject({ status: 'ok' })
  })

  it('refuses a write through a link inside the folder that leads outside', async () => {
    const outside = tempDir('outside')
    const t = await createTestCore({
      script: [call('l1', 'write_file', { path: 'link/x.txt', content: 'leak' }), say('done')],
    })
    const project = await t.core.projects.create({
      mode: 'create',
      name: 'Site',
      parent: tempDir('parent'),
    })
    symlinkSync(outside, join(project.folder, 'link'))
    const session = await t.core.sessions.create({ projectId: project.id })
    const turn = await t.core.startTurn(session.id, { text: 'go', skill: 'code', ask: approve })
    const events = await collect(turn.events)
    expect(existsSync(join(outside, 'x.txt'))).toBe(false)
    expect(resultOf(events, 'l1')).toMatchObject({ status: 'denied' })
  })

  it('works in the project folder, not in the settings workspace', async () => {
    const { project, t } = await run([call('p1', 'write_file', { path: 'a.txt', content: 'a' })])
    expect(existsSync(join(project.folder, 'a.txt'))).toBe(true)
    expect(existsSync(join(t.workspace, 'a.txt'))).toBe(false)
  })
})

describe('General and legacy chats keep the broader folders', () => {
  it('a chat with no project works in the General folder and may use settings folders', async () => {
    const t = await createTestCore({
      script: [call('g1', 'write_file', { path: 'g.txt', content: 'g' }), say('done')],
    })
    const session = await t.core.sessions.create()
    expect(session.projectId).toBe('general')
    const turn = await t.core.startTurn(session.id, { text: 'go', skill: 'code', ask: approve })
    await collect(turn.events)
    expect(readFileSync(join(t.workspace, 'g.txt'), 'utf8')).toBe('g')
  })

  it('General asks (does not block) about a change outside its folders', () => {
    const { decide } = gateFor(false)
    return expect(
      decide('write_file', { path: '/elsewhere/x.txt', content: 'x' }),
    ).resolves.toMatchObject({
      action: 'ask',
    })
  })
})

function gateFor(confined: boolean) {
  const home = '/Users/tester'
  const folder = `${home}/SIRUS/Site`
  const assembly = assemble(
    SirusCoreConfigSchema.parse({
      runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
      dataDir: `${home}/data`,
      workspaceRoots: [`${home}/SIRUS/General`],
    }),
    { env: { HOME: home }, realpath: (path) => path },
  )
  const scoped = assembly.scoped({ roots: [folder], confined })
  const tool = (name: string): ToolDefinition => {
    const found = scoped.coding.find((t) => t.spec.name === name)
    if (found === undefined) throw new Error(`no tool ${name}`)
    return found
  }
  const decide = (name: string, args: Record<string, unknown>) =>
    scoped.policy.decide({ id: 'c', name, arguments: args } satisfies ToolCall, tool(name), {
      turnId: 't',
      cwd: folder,
    } as unknown as TurnInput)
  return { folder, decide }
}

describe('the confined gate', () => {
  it.each([
    ['write_file', { path: '/Users/tester/other/x.txt', content: 'x' }],
    ['edit_file', { path: '/Users/tester/other/x.txt', old_string: 'a', new_string: 'b' }],
    ['delete_paths', { paths: ['/Users/tester/other/x.txt'] }],
    ['write_file', { path: '../other/x.txt', content: 'x' }],
    ['run_shell', { command: 'rm /Users/tester/other/x.txt' }],
    ['run_shell', { command: 'echo hi > /Users/tester/other/x.txt' }],
  ])('blocks %s outside the folder', async (name, args) => {
    const { decide } = gateFor(true)
    expect((await decide(name, args)).action).toBe('block')
  })

  it.each([
    ['run_shell', { command: 'cp a "$DEST"' }],
    ['run_shell', { command: 'echo hi > "$OUT/x.txt"' }],
    ['run_shell', { command: 'rm -rf $TARGET' }],
  ])('blocks %s when the changed path cannot be resolved', async (name, args) => {
    const { decide } = gateFor(true)
    expect((await decide(name, args)).action).toBe('block')
  })

  it('does not block output thrown away to /dev/null', async () => {
    const { decide } = gateFor(true)
    expect((await decide('run_shell', { command: 'npm test > /dev/null 2>&1' })).action).not.toBe(
      'block',
    )
  })

  it('leaves commands with no changing effects to the gate', async () => {
    const { decide } = gateFor(true)
    expect((await decide('run_shell', { command: 'npm test' })).action).not.toBe('block')
  })

  it('does not block changes inside the folder (the usual card still applies)', async () => {
    const { decide, folder } = gateFor(true)
    expect((await decide('write_file', { path: `${folder}/a.txt`, content: 'x' })).action).toBe(
      'ask',
    )
    expect((await decide('write_file', { path: 'sub/a.txt', content: 'x' })).action).toBe('ask')
    expect((await decide('delete_paths', { paths: [`${folder}/a.txt`] })).action).toBe('ask')
  })
})

describe('scopeFor', () => {
  const general = '/h/SIRUS/General'
  const project = (over: Partial<ProjectRecord>): ProjectRecord => ({
    id: 'p',
    name: 'P',
    folder: '/h/Work/P',
    kind: 'folder',
    createdAt: '2026-12-09T10:00:00.000Z',
    ...over,
  })
  it('confines a folder project to its folder', () => {
    expect(
      scopeFor({ project: project({}), generalFolder: general, workspaceRoots: ['/h/x'] }),
    ).toEqual({ cwd: '/h/Work/P', roots: ['/h/Work/P'], confined: true })
  })
  it('gives General, and chats migrated into the General folder, the settings folders too', () => {
    const roots = ['/h/x']
    const expected = { cwd: general, roots: [general, '/h/x'], confined: false }
    expect(
      scopeFor({
        project: project({ id: 'general', kind: 'general', folder: general }),
        generalFolder: general,
        workspaceRoots: roots,
      }),
    ).toEqual(expected)
    expect(
      scopeFor({
        project: project({ folder: general }),
        generalFolder: general,
        workspaceRoots: roots,
      }),
    ).toEqual(expected)
  })
})
