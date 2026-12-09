import { describe, expect, it } from 'vitest'
import { run, type CliIo } from './run.js'

function captureIo(): { io: CliIo; out: () => string; err: () => string } {
  const out: string[] = []
  const err: string[] = []
  return {
    io: { stdout: (text) => out.push(text), stderr: (text) => err.push(text) },
    out: () => out.join(''),
    err: () => err.join(''),
  }
}

describe('run', () => {
  it.each(['--version', '-V'])('prints the version for %s', async (flag) => {
    const { io, out } = captureIo()
    const code = await run([flag], io)
    expect(code).toBe(0)
    expect(out()).toMatch(/^\d+\.\d+\.\d+\S*\n$/)
  })

  it.each(['--help', '-h'])('prints usage for %s', async (flag) => {
    const { io, out } = captureIo()
    const code = await run([flag], io)
    expect(code).toBe(0)
    expect(out()).toContain('Usage: sirus')
    expect(out()).toContain('--version')
  })

  it('prints usage and exits 0 when given no arguments', async () => {
    const { io, out } = captureIo()
    expect(await run([], io)).toBe(0)
    expect(out()).toContain('Usage: sirus')
  })

  it('reports unknown options on stderr with a non-zero exit', async () => {
    const { io, out, err } = captureIo()
    const code = await run(['--bogus'], io)
    expect(code).toBe(1)
    expect(out()).toBe('')
    expect(err()).toContain('unknown option')
  })

  it('reports unknown commands on stderr with a non-zero exit', async () => {
    const { io, err } = captureIo()
    expect(await run(['frobnicate'], io)).toBe(1)
    expect(err()).toContain('frobnicate')
  })

  it('rethrows unexpected non-CLI errors', async () => {
    const io: CliIo = {
      stdout: () => {
        throw new Error('disk full')
      },
      stderr: () => undefined,
    }
    await expect(run(['--help'], io)).rejects.toThrow('disk full')
  })
})
