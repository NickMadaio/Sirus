import { describe, expect, it } from 'vitest'
import { createKit } from './__fixtures__/computer-kit.js'
import { HelperError } from './helper-client.js'
import { permissionMessage } from './permission-message.js'

const always = () => ({ approve: ['read', 'act'] as const, scope: 'always' as const })

describe('a helper that macOS has not trusted', () => {
  it('names SIRUS Helper and the fix for Accessibility, not made-up steps', async () => {
    const kit = await createKit({ answer: always })
    kit.responders.snapshot = () => {
      throw new HelperError('remote', 'snapshot', 'not trusted', 'ax_not_trusted')
    }
    const result = await kit.run('computer_snapshot', {})
    expect(result).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    const message = result.ok ? '' : result.error.message
    expect(message).toContain('SIRUS Helper')
    expect(message).toContain('Accessibility')
    expect(message).toContain('Settings › Permissions & access')
    expect(message).toContain('Reset and ask again')
    expect(message).toContain('Nothing was changed')
  })

  it('does the same for Screen Recording', async () => {
    const kit = await createKit({ answer: always })
    kit.responders.snapshot = () => {
      throw new HelperError('remote', 'snapshot', 'denied', 'screen_recording_denied')
    }
    const result = await kit.run('computer_snapshot', {})
    expect(result.ok ? '' : result.error.message).toContain('Screen Recording')
  })

  it('leaves other helper failures as they were', async () => {
    const kit = await createKit({ answer: always })
    kit.responders.snapshot = () => {
      throw new HelperError('timeout', 'snapshot', 'slow')
    }
    const result = await kit.run('computer_snapshot', {})
    expect(result.ok ? '' : result.error.message).not.toContain('Permissions & access')
  })
})

describe('permissionMessage', () => {
  it('knows the two permission codes and nothing else', () => {
    expect(permissionMessage('ax_not_trusted')).toContain('Accessibility')
    expect(permissionMessage('screen_recording_denied')).toContain('Screen Recording')
    expect(permissionMessage('screen_not_trusted')).toContain('Screen Recording')
    expect(permissionMessage('timeout')).toBeUndefined()
    expect(permissionMessage(undefined)).toBeUndefined()
  })
})

describe('SIRUS opening itself', () => {
  it.each(['SIRUS', 'sirus', 'SIRUS Helper', 'app.sirus.desktop', 'app.sirus.helper'])(
    'refuses computer_open_app("%s") and says where the user app is',
    async (app) => {
      const kit = await createKit({ answer: always })
      const result = await kit.run('computer_open_app', { app })
      expect(result).toMatchObject({ ok: false })
      expect(result.ok ? '' : result.error.message).toContain('behind SIRUS')
      expect(kit.calls.filter((c) => c.method === 'open_app')).toHaveLength(0)
    },
  )

  it('still opens other apps', async () => {
    const kit = await createKit({ answer: always })
    expect((await kit.run('computer_open_app', { app: 'Notes' })).ok).toBe(true)
  })
})
