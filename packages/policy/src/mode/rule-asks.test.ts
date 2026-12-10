import { describe, expect, it } from 'vitest'
import { callOf, shellTool, testGate, toolWith, turnInput } from '../__fixtures__/gate.js'
import { WORKSPACE } from '../__fixtures__/env.js'
import type { RuleLayers } from '../rules.js'
import { withPermissionMode } from './with-mode.js'

const rules = (patch: Partial<RuleLayers>): RuleLayers => ({
  user: [],
  project: [],
  session: [],
  ...patch,
})

describe('modes never lift an ask the user wrote as a rule', () => {
  it.each(['edits', 'auto'] as const)(
    'a rule asking before writing deploy/** still asks in %s',
    async (mode) => {
      const gate = testGate({
        rules: rules({
          user: [{ match: { pathGlob: `${WORKSPACE}/deploy/**` }, tier: 'confirm' }],
        }),
      })
      const moded = withPermissionMode(gate, mode, gate)
      const write = (path: string) =>
        moded.decide(callOf('write_file', { path }), toolWith('write_file', 'confirm'), turnInput())
      expect((await write(`${WORKSPACE}/deploy/a.yml`)).action).toBe('ask')
      expect((await write(`${WORKSPACE}/src/a.ts`)).action).toBe('run')
    },
  )

  it('a rule asking about a shell command still asks in auto', async () => {
    const gate = testGate({
      rules: rules({ project: [{ match: { command: 'make deploy' }, tier: 'confirm' }] }),
    })
    const moded = withPermissionMode(gate, 'auto', gate)
    const decision = await moded.decide(
      callOf('shell', { command: 'make deploy' }),
      shellTool,
      turnInput(),
    )
    expect(decision.action).toBe('ask')
  })

  it('a shell command with no such rule runs in auto', async () => {
    const gate = testGate({
      rules: rules({ project: [{ match: { command: 'make deploy' }, tier: 'confirm' }] }),
    })
    const moded = withPermissionMode(gate, 'auto', gate)
    const decision = await moded.decide(
      callOf('shell', { command: 'make build' }),
      shellTool,
      turnInput(),
    )
    expect(decision.action).toBe('run')
  })
})
