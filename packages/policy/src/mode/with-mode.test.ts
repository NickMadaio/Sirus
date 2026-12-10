import {
  PERMISSION_MODES,
  type PolicyDecision,
  type PolicyGate,
  type ToolDefinition,
  type TurnInput,
} from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import type { PolicyAssessment } from '../gate.js'
import { SAFE, type Part } from '../risk.js'
import { withPermissionMode } from './with-mode.js'

const input = {} as TurnInput
const toolOf = (name: string): ToolDefinition =>
  ({ spec: { name }, tier: 'confirm', sideEffects: 'local' }) as unknown as ToolDefinition
const callOf = (name: string) => ({ id: 'c1', name, arguments: {} })

const part = (over: Partial<Part> = {}): Part => ({ ...SAFE, text: '', paths: [], ...over })
const assessor = (parts: readonly Part[]) => ({
  assess: () => ({ parts }) as unknown as PolicyAssessment,
})
const gateSaying = (decision: PolicyDecision): PolicyGate => ({
  decide: () => Promise.resolve(decision),
})

const ASK: PolicyDecision = { action: 'ask', reason: 'asks first', lines: ['Does a thing'] }
const BLOCK: PolicyDecision = { action: 'block', reason: 'never' }

async function actionOf(mode: (typeof PERMISSION_MODES)[number], name: string, d: PolicyDecision) {
  const gate = withPermissionMode(gateSaying(d), mode, assessor([part()]))
  return gate.decide(callOf(name), toolOf(name), input)
}

describe('withPermissionMode', () => {
  it('never lifts a block, in any mode, for any tool', async () => {
    for (const mode of PERMISSION_MODES) {
      for (const name of ['write_file', 'run_shell', 'read_page', 'computer_click', 'remember']) {
        expect(await actionOf(mode, name, BLOCK)).toEqual(BLOCK)
      }
    }
  })

  it('lets edits run a file change inside the project', async () => {
    expect((await actionOf('edits', 'write_file', ASK)).action).toBe('run')
  })

  it('keeps asking about a change outside the project, in edits and auto', async () => {
    const outside = part({
      effects: [{ kind: 'write', paths: [{ path: '/etc/x', zone: 'elsewhere' }] }],
    })
    for (const mode of ['edits', 'auto'] as const) {
      const gate = withPermissionMode(gateSaying(ASK), mode, assessor([outside]))
      const decision = await gate.decide(callOf('write_file'), toolOf('write_file'), input)
      expect(decision.action).toBe('ask')
    }
  })

  it('names the modes that would run an asked call, leaving out the current one', async () => {
    const decision = await actionOf('smart', 'write_file', ASK)
    expect(decision.action).toBe('ask')
    expect(decision.runsIn).toEqual(['edits', 'auto'])
    expect((await actionOf('edits', 'run_shell', ASK)).runsIn).toEqual(['auto'])
  })

  it('offers smart when ask mode asks about a call the gate would have run', async () => {
    const decision = await actionOf('ask', 'run_shell', { action: 'run', reason: 'ok' })
    expect(decision.action).toBe('ask')
    expect(decision.runsIn).toEqual(['smart', 'edits', 'auto'])
  })

  it('leaves runsIn off when no mode would run it', async () => {
    expect('runsIn' in (await actionOf('smart', 'read_page', ASK))).toBe(false)
  })

  it('blocks a shell command in plan mode', async () => {
    const decision = await actionOf('plan', 'run_shell', { action: 'run', reason: 'ok' })
    expect(decision.action).toBe('block')
  })

  describe('use_computer', () => {
    const RUN: PolicyDecision = { action: 'run', reason: 'ok' }

    it('is blocked in plan mode', async () => {
      expect((await actionOf('plan', 'use_computer', RUN)).action).toBe('block')
    })

    it('asks in ask mode', async () => {
      expect((await actionOf('ask', 'use_computer', RUN)).action).toBe('ask')
    })

    it('runs in auto mode when the gate asked, leaving payments to the sub-turn', async () => {
      expect((await actionOf('auto', 'use_computer', ASK)).action).toBe('run')
    })
  })
})
