import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createBrain, createNoteWriter } from '@sirus/memory'
import type { ExecFn } from '@sirus/platform'
import { createFakeHelper, type FakeHelper } from './testing/fake-helper.js'
import { call, collect, createTestCore, say, tempDir } from './testing/harness.js'

const HOME = '/Users/tester'

const execFor =
  (app = { name: 'Notes', bundle: 'com.apple.Notes' }): ExecFn =>
  (command, args) => {
    if (command === 'lsappinfo' && args[0] === 'front') {
      return Promise.resolve({ code: 0, stdout: 'ASN:0x0-0x1:\n', stderr: '' })
    }
    if (command === 'lsappinfo') {
      return Promise.resolve({
        code: 0,
        stdout: `"LSDisplayName"="${app.name}"\n"CFBundleIdentifier"="${app.bundle}"\n`,
        stderr: '',
      })
    }
    if (command === 'mdfind')
      return Promise.resolve({ code: 0, stdout: `${args[1] ?? ''}/a.txt\n`, stderr: '' })
    return Promise.resolve({ code: 1, stdout: '', stderr: 'unexpected' })
  }
const exec = execFor()

/** The shared fake helper, taught to answer the calls `look_at_screen` makes. */
function screenHelper(): FakeHelper {
  const base = createFakeHelper()
  return {
    ...base,
    call(method: string, ...rest: unknown[]) {
      if (method === 'permissions')
        return Promise.resolve({ accessibility: true, screenRecording: true }) as never
      if (method === 'ocr') {
        return Promise.resolve({
          pid: 4242,
          boxes: [
            { text: 'Quarterly plan, token: abc123secret', frame: [0, 0, 9, 9], confidence: 0.9 },
          ],
        }) as never
      }
      return (base.call as (...args: unknown[]) => Promise<never>)(method, ...rest)
    },
    methods: base.methods,
  } as FakeHelper
}

interface Options {
  readonly screen?: boolean
  readonly platform?: NodeJS.Platform
  readonly brain?: Awaited<ReturnType<typeof makeBrain>>
  readonly exec?: ExecFn
  readonly projectFolder?: boolean
  readonly script?: Parameters<typeof createTestCore>[0]['script']
}

async function makeBrain() {
  const base = tempDir('brain')
  const { brain } = await createBrain(join(base, 'Brain'), { locatorFile: join(base, 'loc.json') })
  const writer = createNoteWriter({ brain })
  await writer.write('Notes/tea.md', '# Tea\nThe user prefers oolong tea.\n', null)
  return { brain, writer }
}

async function setup(options: Options = {}) {
  const spawned: FakeHelper[] = []
  const t = await createTestCore({
    script: options.script ?? [say('ok')],
    exec: options.exec ?? exec,
    config: { screen: { enabled: options.screen === true } },
    deps: {
      os: { platform: options.platform ?? 'darwin', homeDir: HOME },
      ...(options.brain === undefined ? {} : { brain: options.brain }),
      computerHelper: {
        exists: () => true,
        trust: () => Promise.resolve({ ok: true }),
        connect: () => {
          const helper = screenHelper()
          spawned.push(helper)
          return helper
        },
        sleep: () => Promise.resolve(),
      },
    },
  })
  const project =
    options.projectFolder === true
      ? await t.core.projects.create({ mode: 'create', name: 'Site', parent: tempDir('parent') })
      : undefined
  const session = await t.core.sessions.create(
    project === undefined ? undefined : { projectId: project.id },
  )
  const turn = await t.core.startTurn(session.id, { text: 'hello there', skill: 'chat' })
  const events = await collect(turn.events)
  await turn.done
  const request = t.provider.requests()[0]
  return {
    t,
    spawned,
    events,
    project,
    names: (request?.tools ?? []).map((tool) => tool.name),
    system: request?.messages[0]?.content ?? '',
  }
}

const toolMessages = (t: Awaited<ReturnType<typeof setup>>['t']) =>
  (t.provider.requests()[1]?.messages ?? []).filter((m) => m.role === 'tool').map((m) => m.content)

describe('awareness in the core', () => {
  it('gives a plain chat the awareness set, and neither screen nor memory tools', async () => {
    const { names, spawned, system } = await setup()
    expect(names).toEqual(['get_time', 'front_app', 'running_apps', 'system_status', 'find_files'])
    expect(system).not.toContain('recall')
    expect(spawned).toHaveLength(0)
  })

  it('runs front_app through the fake system', async () => {
    const { t } = await setup({
      script: [call('c1', 'front_app', {}), say('Notes is open.')],
    })
    expect(toolMessages(t)[0]).toContain('App: Notes')
  })

  it('adds look_at_screen only when screen.enabled is on, without turning computer use on', async () => {
    const off = await setup()
    expect(off.names).not.toContain('look_at_screen')
    const on = await setup({ screen: true })
    expect(on.names).toContain('look_at_screen')
    expect(on.names).not.toContain('computer_snapshot')
  })

  it('reads the screen through the helper and strips secrets', async () => {
    const { t, spawned } = await setup({
      screen: true,
      script: [call('c1', 'look_at_screen', {}), say('Seen.')],
    })
    const text = toolMessages(t)[0] ?? ''
    expect(text).toContain('Quarterly plan')
    expect(text).not.toContain('abc123secret')
    expect(spawned[0]?.methods()).not.toContain('act')
  })

  it('keeps front_app to the name when the helper is not in use', async () => {
    const { t, spawned } = await setup({ script: [call('c1', 'front_app', {}), say('x')] })
    expect(toolMessages(t)[0]).not.toContain('Window title')
    expect(spawned).toHaveLength(0)
  })

  it('adds the window title once the helper is available, via the deny list', async () => {
    const { t } = await setup({ screen: true, script: [call('c1', 'front_app', {}), say('x')] })
    // The fake helper's front app is Mail, not Notes, so the title is withheld, not guessed.
    expect(toolMessages(t)[0]).not.toContain('Window title')
    const mail = await setup({
      screen: true,
      exec: execFor({ name: 'Mail', bundle: 'com.apple.mail' }),
      script: [call('c1', 'front_app', {}), say('x')],
    })
    expect(toolMessages(mail.t)[0]).toContain('Window title: Inbox')
  })

  it('never reads the title of a denied app', async () => {
    const { t, spawned } = await setup({
      screen: true,
      exec: execFor({ name: '1Password', bundle: 'com.1password.1password' }),
      script: [call('c1', 'front_app', {}), say('x')],
    })
    expect(toolMessages(t)[0]).toContain('App: 1Password')
    expect(toolMessages(t)[0]).not.toContain('Window title')
    expect(spawned[0]?.methods() ?? []).not.toContain('window_title')
  })

  it('searches only the project folder for a chat in a folder project', async () => {
    const { t, project } = await setup({
      projectFolder: true,
      script: [call('c1', 'find_files', { query: 'a' }), say('x')],
    })
    expect(toolMessages(t)[0]).toContain(`${project?.folder ?? 'missing'}/a.txt`)
    const general = await setup({ script: [call('c1', 'find_files', { query: 'a' }), say('x')] })
    expect(toolMessages(general.t)[0]).toContain(`${HOME}/a.txt`)
  })

  it('answers "not available" on other systems instead of failing', async () => {
    const { t, names } = await setup({
      platform: 'win32',
      script: [call('c1', 'system_status', {}), say('x')],
    })
    expect(names).toContain('system_status')
    expect(toolMessages(t)[0]).toContain('not available on this system yet')
  })
})

describe('memory in the core', () => {
  it('registers the brain tools and the prompt lines when there is a brain', async () => {
    const brain = await makeBrain()
    const { names, system } = await setup({ brain })
    expect(names).toEqual(
      expect.arrayContaining(['recall', 'read_note', 'remember', 'update_note']),
    )
    expect(system).toContain('recall')
  })

  it('recalls a note from the brain', async () => {
    const brain = await makeBrain()
    const { t } = await setup({
      brain,
      script: [call('c1', 'recall', { query: 'oolong' }), say('Oolong.')],
    })
    expect(toolMessages(t)[0]).toContain('Notes/tea.md')
  })
})
