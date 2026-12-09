import { describe, expect, it } from 'vitest'
import { nodeExec } from './exec.js'

describe('nodeExec', () => {
  it('passes stdin through and captures output', async () => {
    const result = await nodeExec(
      process.execPath,
      ['-e', 'process.stdin.pipe(process.stdout); console.error("err")'],
      { input: 'hello' },
    )
    expect(result).toEqual({ code: 0, stdout: 'hello', stderr: 'err\n' })
  })

  it('resolves non-zero exits', async () => {
    const result = await nodeExec(process.execPath, ['-e', 'process.exit(3)'])
    expect(result.code).toBe(3)
  })

  it('maps a missing program to unsupported', async () => {
    await expect(nodeExec('sirus-no-such-program-xyz', [])).rejects.toMatchObject({
      code: 'unsupported',
    })
  })

  it('times out', async () => {
    await expect(
      nodeExec(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], { timeoutMs: 100 }),
    ).rejects.toMatchObject({ code: 'timeout' })
  })

  it('cancels on abort, including before start', async () => {
    const controller = new AbortController()
    const pending = nodeExec(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], {
      signal: controller.signal,
    })
    setTimeout(() => {
      controller.abort()
    }, 50)
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
    await expect(
      nodeExec(process.execPath, ['-e', ''], { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'cancelled' })
  })

  it('honours cwd', async () => {
    const result = await nodeExec(process.execPath, ['-e', 'console.log(process.cwd())'], {
      cwd: '/',
    })
    expect(result.stdout.trim()).toBe('/')
  })
})
