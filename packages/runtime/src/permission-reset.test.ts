import { describe, expect, it } from 'vitest'
import type { ExecFn } from '@sirus/platform'
import { resetTccEntries, TCC_RESET_COMMANDS } from './permission-reset.js'

describe('resetTccEntries', () => {
  it('forgets Accessibility and Screen Recording for the helper and the app', async () => {
    const ran: string[] = []
    const exec: ExecFn = (command, args) => {
      ran.push([command, ...args].join(' '))
      return Promise.resolve({ code: 0, stdout: '', stderr: '' })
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

  it('names the failure when tccutil refuses', async () => {
    const exec: ExecFn = () => Promise.resolve({ code: 1, stdout: '', stderr: 'nope' })
    await expect(resetTccEntries(exec)).rejects.toThrow(/could not reset/i)
  })

  it('names the failure when tccutil cannot run', async () => {
    const exec: ExecFn = () => Promise.reject(new Error('spawn'))
    await expect(resetTccEntries(exec)).rejects.toThrow(/could not reset/i)
  })
})
