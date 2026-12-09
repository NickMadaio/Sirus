import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../run.js'
import {
  callTool,
  captureIo,
  createFakeEnv,
  createFakeProvider,
  loadedModel,
  modelInfo,
  say,
  scriptedLines,
} from '../testing/fakes.js'

function setup(script: Parameters<typeof createFakeProvider>[0] extends infer O ? O : never) {
  const provider = createFakeProvider({
    models: [modelInfo('qwen:4b')],
    loaded: [loadedModel('qwen:4b', 16384)],
    ...script,
  })
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'sirus-cli-ws-')))
  const env = createFakeEnv({ provider, lines: scriptedLines(['y']) })
  return { provider, workspace, env }
}

describe('sirus chat with real tools, then undo and sessions', () => {
  it('writes a file after approval, undoes it, and lists and shows the session', async () => {
    const { workspace, env } = setup({
      script: [callTool('w1', 'write_file', { path: 'note.txt', content: 'hello' }), say('Saved.')],
    })
    const chat = captureIo()
    const code = await run(
      [
        '--no-color',
        'chat',
        '--skill',
        'code',
        '--workspace',
        workspace,
        '--mode',
        'native',
        'save a note',
      ],
      chat.io,
      () => env,
    )
    expect(code).toBe(0)
    expect(chat.out()).toContain('code skill')
    expect(chat.out()).toContain('Approve?')
    expect(readFileSync(join(workspace, 'note.txt'), 'utf8')).toBe('hello')

    const list = captureIo()
    await run(['--no-color', 'sessions'], list.io, () => env)
    expect(list.out()).toContain('save a note')
    const id = /(sess_\d+)/.exec(list.out())?.[1] ?? ''
    const shown = captureIo()
    await run(['--no-color', 'sessions', 'show', id], shown.io, () => env)
    expect(shown.out()).toContain('save a note')
    expect(shown.out()).toContain('Saved.')
    const missing = captureIo()
    expect(await run(['sessions', 'show', 'nope'], missing.io, () => env)).toBe(1)

    const undo = captureIo()
    expect(await run(['--no-color', 'undo'], undo.io, () => env)).toBe(0)
    expect(undo.out()).toContain('1 change(s) restored')
    expect(existsSync(join(workspace, 'note.txt'))).toBe(false)
    const again = captureIo()
    expect(await run(['undo'], again.io, () => env)).toBe(1)
    expect(again.err()).toContain('Nothing to undo')
  })

  it('--orchestrator turns the router on for the turn and says so', async () => {
    const { env } = setup({ script: [say('Hi!')] })
    const on = captureIo()
    const code = await run(
      ['--no-color', 'chat', '--orchestrator', '--mode', 'native', 'hello'],
      on.io,
      () => env,
    )
    expect(on.err()).toBe('')
    expect(code).toBe(0)
    expect(on.out()).toContain('orchestrator')
    const { env: env2 } = setup({ script: [say('Hi!')] })
    const off = captureIo()
    expect(await run(['--no-color', 'chat', '--mode', 'native', 'hello'], off.io, () => env2)).toBe(
      0,
    )
    expect(off.out()).not.toContain('orchestrator')
  })

  it('says so when there are no sessions, and rejects a bad skill', async () => {
    const { env } = setup({ script: [] })
    const none = captureIo()
    await run(['sessions', 'list'], none.io, () => env)
    expect(none.out()).toContain('No sessions yet')
    const bad = captureIo()
    expect(await run(['chat', '--skill', 'magic', 'hi'], bad.io, () => env)).toBe(1)
    expect(bad.err()).toContain('Invalid chat options')
  })
})
