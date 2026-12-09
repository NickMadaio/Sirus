import { describe, expect, it } from 'vitest'
import { createPlatform, type ExecFn } from '@sirus/platform'
import { useSandbox } from './__fixtures__/kit.js'
import { createClipboardTools } from './clipboard-tools.js'

const sandbox = useSandbox()

function fakeClipboard(initial: string, failWrite = false) {
  const state = { text: initial, writes: [] as string[] }
  const exec: ExecFn = (command, _args, options) => {
    if (command === 'pbcopy') {
      if (failWrite) return Promise.resolve({ code: 1, stdout: '', stderr: 'denied' })
      state.text = options?.input ?? ''
      state.writes.push(state.text)
      return Promise.resolve({ code: 0, stdout: '', stderr: '' })
    }
    return Promise.resolve({ code: 0, stdout: state.text, stderr: '' })
  }
  const platform = createPlatform({ os: { platform: 'darwin', homeDir: '/h' }, env: {}, exec })
  const [write, restore, read] = createClipboardTools(platform)
  if (write === undefined || restore === undefined || read === undefined) throw new Error('tools')
  return { state, write, restore, read }
}

describe('clipboard tools', () => {
  it('writes, then restores the previous contents', async () => {
    const { ctx } = sandbox()
    const { state, write, restore } = fakeClipboard('before')
    expect((await write.run({ text: 'new text' }, ctx())).ok).toBe(true)
    expect(state.text).toBe('new text')
    expect((await restore.run({}, ctx())).content).toBe('Clipboard restored.')
    expect(state.text).toBe('before')
    expect(await restore.run({}, ctx())).toMatchObject({ ok: false, error: { code: 'validation' } })
  })

  it('reads the clipboard as untrusted text', async () => {
    const { ctx } = sandbox()
    const { read } = fakeClipboard('secret-ish')
    expect(await read.run({}, ctx())).toMatchObject({
      ok: true,
      untrusted: true,
      content: 'secret-ish',
    })
    expect((await fakeClipboard('').read.run({}, ctx())).content).toBe('[clipboard is empty]')
    expect((await fakeClipboard('x'.repeat(30_000)).read.run({}, ctx())).content).toContain(
      '[truncated]',
    )
  })

  it('surfaces clipboard failures as tool_failed', async () => {
    const { ctx } = sandbox()
    const { write } = fakeClipboard('a', true)
    expect(await write.run({ text: 'b' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'tool_failed' },
    })
    const broken = createPlatform({
      os: { platform: 'darwin', homeDir: '/h' },
      env: {},
      exec: () => Promise.reject(new Error('no pbpaste')),
    })
    const [w, r, rd] = createClipboardTools(broken)
    expect(await rd?.run({}, ctx())).toMatchObject({ ok: false })
    expect(await w?.run({ text: 'x' }, ctx())).toMatchObject({ ok: false })
    expect(await r?.run({}, ctx())).toMatchObject({ ok: false })
  })

  it('still writes when the previous contents cannot be read', async () => {
    const { ctx } = sandbox()
    const calls: string[] = []
    const exec: ExecFn = (command) => {
      calls.push(command)
      return command === 'pbpaste'
        ? Promise.reject(new Error('no'))
        : Promise.resolve({ code: 0, stdout: '', stderr: '' })
    }
    const [write, restore] = createClipboardTools(
      createPlatform({ os: { platform: 'darwin', homeDir: '/h' }, env: {}, exec }),
    )
    const result = await write?.run({ text: 'hello' }, ctx())
    expect(result?.content).toContain('could not be read')
    expect(await restore?.run({}, ctx())).toMatchObject({ ok: false })
  })

  it('writes and restores are confirm tier; reads are too, since they expose private data', () => {
    const tools = fakeClipboard('')
    expect([tools.write, tools.restore, tools.read].map((t) => [t.tier, t.sideEffects])).toEqual([
      ['confirm', 'local'],
      ['confirm', 'local'],
      ['confirm', 'local'],
    ])
  })
})
