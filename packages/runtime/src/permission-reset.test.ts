import { describe, expect, it } from 'vitest'
import type { ExecFn } from '@sirus/platform'
import { resetTccEntries, TCC_RESET_COMMANDS } from './permission-reset.js'

const ok: ExecFn = () => Promise.resolve({ code: 0, stdout: '', stderr: '' })

describe('resetTccEntries', () => {
  it('forgets Accessibility and Screen Recording for the helper and the app', async () => {
    const ran: string[] = []
    const exec: ExecFn = (command, args) => {
      ran.push([command, ...args].join(' '))
      return ok(command, args)
    }
    await resetTccEntries(exec)
    expect(ran).toEqual([
      '/usr/bin/tccutil reset Accessibility app.sirus.helper',
      '/usr/bin/tccutil reset ScreenCapture app.sirus.helper',
      '/usr/bin/tccutil reset Accessibility app.sirus.desktop',
      '/usr/bin/tccutil reset ScreenCapture app.sirus.desktop',
    ])
    expect(TCC_RESET_COMMANDS).toHaveLength(4)
  })

  it('passes the abort signal to every command', async () => {
    const seen: (AbortSignal | undefined)[] = []
    const controller = new AbortController()
    await resetTccEntries((command, args, options) => {
      seen.push(options?.signal)
      return ok(command, args)
    }, controller.signal)
    expect(seen).toEqual([
      controller.signal,
      controller.signal,
      controller.signal,
      controller.signal,
    ])
  })

  it('runs all four even when one fails, and names which failed without tccutil text', async () => {
    const ran: string[] = []
    const exec: ExecFn = (command, args) => {
      ran.push(args.join(' '))
      return Promise.resolve(
        args[2] === 'app.sirus.helper' && args[1] === 'ScreenCapture'
          ? { code: 1, stdout: '', stderr: '/Users/secret/path tccutil: boom' }
          : { code: 0, stdout: '', stderr: '' },
      )
    }
    const error = await resetTccEntries(exec).catch((e: unknown) => e as Error)
    expect(ran).toHaveLength(4)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/could not reset/i)
    expect((error as Error).message).toContain('Screen Recording')
    expect((error as Error).message).not.toContain('secret')
    expect(String((error as Error).cause)).toContain('boom')
  })

  it('reports a command that cannot run the same way', async () => {
    const exec: ExecFn = () => Promise.reject(new Error('spawn failed'))
    await expect(resetTccEntries(exec)).rejects.toThrow(/could not reset/i)
  })
})
