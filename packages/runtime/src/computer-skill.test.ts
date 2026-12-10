import { describe, expect, it } from 'vitest'
import { createToolRegistry, defineTool, toolOk, type ToolDefinition } from '@sirus/contracts'
import { z } from 'zod'
import { computerAvailability } from './computer-availability.js'
import type { ComputerKit } from './computer-kit.js'
import { routeSkill, promptForSkill, toolsForSkill, type ToolKit } from './skills.js'
import { createRouting } from './routing.js'
import { scriptedProvider } from './testing/harness.js'

const tool = (name: string): ToolDefinition =>
  defineTool({
    name,
    description: name,
    inputSchema: z.strictObject({}),
    tier: 'auto',
    sideEffects: 'none',
    run: () => Promise.resolve(toolOk('ok')),
  })

const kitWith = (availability: ComputerKit['availability']): ToolKit => ({
  getTime: tool('get_time'),
  coding: [tool('read_file')],
  web: [tool('web_search')],
  computer: {
    availability,
    prepare: () => Promise.resolve([]),
    close: () => undefined,
    takeNotice: () => undefined,
    helperRunning: false,
    screenAccess: () => Promise.resolve({ status: 'unavailable' as const }),
    requestScreenAccess: () => Promise.resolve({ status: 'unavailable' as const }),
    permissions: () => Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    requestPermission: () => Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    resetPermissions: () => Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    screenAvailability: { available: false, reason: 'off' },
    screenTools: () => [],
    windowTitle: undefined,
  },
  awareness: [],
  screen: [],
})

describe('the computer skill', () => {
  it('offers exactly the tools it is given', () => {
    const registry = toolsForSkill('computer', kitWith({ available: true }), [
      tool('computer_snapshot'),
    ])
    expect(registry.list().map((t) => t.spec.name)).toEqual(['computer_snapshot'])
  })

  it('is unavailable, with the reason, when no tools were made', () => {
    expect(() => toolsForSkill('computer', kitWith(computerAvailability(false, 'darwin')))).toThrow(
      'Computer use is off',
    )
    expect(() => toolsForSkill('computer', kitWith(computerAvailability(true, 'win32')))).toThrow(
      'only available on macOS',
    )
    expect(() => toolsForSkill('computer', kitWith({ available: true }))).toThrow('not ready')
  })

  it('leaves the other skills alone', () => {
    const kit = kitWith({ available: true })
    expect(
      toolsForSkill('chat', kit)
        .list()
        .map((t) => t.spec.name),
    ).toEqual(['get_time', 'web_search'])
    expect(createToolRegistry([]).list()).toHaveLength(0)
  })

  it('has short guidance that tells the model to snapshot first and not get around asks', () => {
    const prompt = promptForSkill('computer') ?? ''
    expect(prompt).toContain('computer_snapshot')
    expect(prompt).toContain('Never try to get around an ask')
    expect(prompt.split('\n').length).toBeLessThan(10)
  })

  it('the text-only router picks it for a request about apps', () => {
    expect(routeSkill('open the Mail app and read my inbox')).toBe('computer')
  })
})

describe('routing when the computer skill cannot run', () => {
  const base = {
    provider: scriptedProvider({ script: [] }),
    profiles: { readFresh: () => Promise.resolve(undefined) } as never,
    clock: { now: () => 0 },
    keepAliveSeconds: 1800,
    roles: undefined,
    policy: undefined,
  }
  const request = {
    text: 'click on the Save button',
    attachments: undefined,
    cwd: '/nowhere',
    orchestrator: false,
    signal: new AbortController().signal,
  }

  it('keeps the rule when it can run, and drops it when it cannot', async () => {
    const on = createRouting({ ...base, computerAvailable: true })
    const off = createRouting({ ...base, computerAvailable: false })
    expect((await on.decide({ ...request, skill: 'auto' })).decision.skill).toBe('computer')
    expect((await off.decide({ ...request, skill: 'auto' })).decision.skill).not.toBe('computer')
    expect(off.table.rules.some((rule) => rule.skill === 'computer')).toBe(false)
  })

  it('still honours a skill the user named', async () => {
    const off = createRouting({ ...base, computerAvailable: false })
    expect((await off.decide({ ...request, skill: 'computer' })).decision.skill).toBe('computer')
  })
})

describe('routing a question about the screen', () => {
  const base = {
    provider: scriptedProvider({ script: [] }),
    profiles: { readFresh: () => Promise.resolve(undefined) } as never,
    clock: { now: () => 0 },
    keepAliveSeconds: 1800,
    roles: undefined,
    policy: undefined,
  }
  const ask = {
    text: 'what is on my screen?',
    attachments: undefined,
    cwd: '/nowhere',
    orchestrator: false,
    skill: 'auto' as const,
    signal: new AbortController().signal,
  }
  const skillFor = async (flags: {
    computerAvailable: boolean
    screenAvailable: boolean
  }): Promise<string> => (await createRouting({ ...base, ...flags }).decide(ask)).decision.skill

  it('reads it in chat only when screen viewing is on', async () => {
    expect(await skillFor({ computerAvailable: true, screenAvailable: true })).toBe('chat')
    expect(await skillFor({ computerAvailable: false, screenAvailable: true })).toBe('chat')
  })

  it('goes to the computer skill when only computer use is on', async () => {
    expect(await skillFor({ computerAvailable: true, screenAvailable: false })).toBe('computer')
  })

  it('stays in chat when both are off, so the model can explain how to turn it on', async () => {
    expect(await skillFor({ computerAvailable: false, screenAvailable: false })).toBe('chat')
  })
})
