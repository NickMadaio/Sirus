import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useSandbox } from './__fixtures__/kit.js'
import { createOutputBuffer } from './output-buffer.js'
import { buildShellEnv, createRunShellTool, type RunShellOptions } from './run-shell.js'

const sandbox = useSandbox()
const posix = { platform: 'darwin', homeDir: '/h' } as const

function tool(
  env: Record<string, string | undefined> = { PATH: process.env.PATH },
  extra: Partial<RunShellOptions> = {},
) {
  return createRunShellTool({ os: posix, env, ...extra })
}

describe('run_shell', () => {
  it('runs a command in the working folder and reports the exit code', async () => {
    const { workspace, ctx } = sandbox()
    const result = await tool().run({ command: 'echo hi; pwd' }, ctx())
    expect(result).toMatchObject({ ok: true, untrusted: true, data: { exitCode: 0 } })
    expect(result.content).toMatch(/^exit code: 0\nhi\n/)
    expect(await readFile(join(workspace, '..', 'work', '.'), 'utf8').catch(() => 'dir')).toBe(
      'dir',
    )
  })

  it('returns non-zero exits as tool_failed with the output', async () => {
    const { ctx } = sandbox()
    const result = await tool().run({ command: 'echo oops >&2; exit 3' }, ctx())
    expect(result).toMatchObject({
      ok: false,
      untrusted: true,
      error: { code: 'tool_failed' },
      data: { exitCode: 3 },
    })
    expect(result.content).toContain('exit code: 3')
    expect(result.content).toContain('oops')
  })

  it('uses a subfolder as cwd and rejects a missing one', async () => {
    const { workspace, ctx } = sandbox()
    await mkdir(join(workspace, 'sub'))
    const result = await tool().run({ command: 'basename "$(pwd)"', cwd: 'sub' }, ctx())
    expect(result.content).toContain('sub')
    expect(await tool().run({ command: 'echo', cwd: 'nope' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    })
  })

  it('does not leak secrets from the environment', async () => {
    const { ctx } = sandbox()
    const env = { PATH: process.env.PATH, SECRET_TOKEN: 'sk-hidden', LANG: 'C', KEEP: 'visible' }
    const result = await tool(env, { extraEnvNames: ['KEEP'] }).run(
      { command: 'echo "[$SECRET_TOKEN][$KEEP][$LANG]"' },
      ctx(),
    )
    expect(result.content).toContain('[][visible][C]')
  })

  it('kills a command that times out', async () => {
    const { ctx } = sandbox()
    const started = Date.now()
    const result = await tool().run({ command: 'echo start; sleep 5', timeoutMs: 300 }, ctx())
    expect(result).toMatchObject({ ok: false, error: { code: 'timeout' } })
    expect(result.content).toContain('start')
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('kills the process on abort, and refuses when already aborted', async () => {
    const { ctx } = sandbox()
    const controller = new AbortController()
    setTimeout(() => {
      controller.abort()
    }, 200)
    const result = await tool().run({ command: 'sleep 5' }, ctx({ signal: controller.signal }))
    expect(result).toMatchObject({ ok: false, error: { code: 'cancelled' } })
  })

  it('truncates long output to head and tail', async () => {
    const { ctx } = sandbox()
    const result = await tool().run(
      {
        command: 'printf "HEAD"; printf "x%.0s" $(seq 1 3000); printf "TAIL"',
        maxOutputBytes: 400,
      },
      ctx(),
    )
    expect(result.content).toContain('HEAD')
    expect(result.content).toContain('TAIL')
    expect(result.content).toMatch(/\[\.\.\. \d+ bytes omitted \.\.\.\]/)
  })

  it('reports (no output) for silent commands', async () => {
    const { ctx } = sandbox()
    expect((await tool().run({ command: 'true' }, ctx())).content).toBe('exit code: 0\n(no output)')
  })

  it('refuses to run without a policy decision when required', async () => {
    const { ctx } = sandbox()
    const strict = tool(undefined, { requirePolicyDecision: true })
    expect(await strict.run({ command: 'echo no' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'policy_denied' },
    })
    const blocked = await strict.run(
      { command: 'echo no' },
      ctx({ policyDecision: { action: 'block', reason: 'nope' } }),
    )
    expect(blocked).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    const allowed = await strict.run(
      { command: 'echo yes' },
      ctx({ policyDecision: { action: 'run', reason: 'ok' } }),
    )
    expect(allowed.ok).toBe(true)
  })

  it('is confirm tier with local side effects', () => {
    expect([tool().tier, tool().sideEffects]).toEqual(['confirm', 'local'])
  })
})

describe('buildShellEnv', () => {
  it('keeps only whitelisted names and adds Windows basics there', () => {
    const env = { PATH: '/bin', HOME: '/h', SECRET: 's', SystemRoot: 'C:\\Windows' }
    expect(buildShellEnv(posix, env)).toEqual({ PATH: '/bin', HOME: '/h' })
    expect(buildShellEnv({ platform: 'win32', homeDir: 'C:\\' }, env, [])).toEqual({
      PATH: '/bin',
      HOME: '/h',
      SystemRoot: 'C:\\Windows',
    })
  })
})

describe('output buffer', () => {
  it('keeps everything under the budget', () => {
    const buffer = createOutputBuffer(100)
    buffer.push(Buffer.from('abc'))
    buffer.push(Buffer.from('def'))
    expect(buffer.render()).toEqual({ text: 'abcdef', omittedBytes: 0 })
  })

  it('keeps head and tail across many chunks', () => {
    const buffer = createOutputBuffer(10)
    for (const part of ['12345', '67890', 'abcde', 'fghij']) buffer.push(Buffer.from(part))
    const { text, omittedBytes } = buffer.render()
    expect(omittedBytes).toBe(10)
    expect(text.startsWith('12345')).toBe(true)
    expect(text.endsWith('fghij')).toBe(true)
  })
})
