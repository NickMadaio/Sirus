import { describe, expect, it } from 'vitest'
import { toolOk, defineTool, type ToolDefinition } from '@sirus/contracts'
import { z } from 'zod'
import { memoryToolsForSkill, promptForSkill, toolsForSkill, type ToolKit } from './skills.js'

const tool = (name: string): ToolDefinition =>
  defineTool({
    name,
    description: name,
    inputSchema: z.object({}),
    tier: 'auto',
    sideEffects: 'none',
    run: () => Promise.resolve(toolOk('ok')),
  })

const kit = (screen: readonly ToolDefinition[]): ToolKit => ({
  getTime: tool('get_time'),
  coding: [tool('read_file'), tool('read_document')],
  web: [tool('web_search')],
  computer: {
    availability: { available: true },
    prepare: () => Promise.resolve([]),
    close: () => undefined,
    takeNotice: () => undefined,
    helperRunning: false,
    screenAccess: () => Promise.resolve({ status: 'unavailable' as const }),
    requestScreenAccess: () => Promise.resolve({ status: 'unavailable' as const }),
    permissions: () => Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    requestPermission: () => Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    resetPermissions: () => Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    screenAvailability: { available: screen.length > 0 },
    screenTools: () => screen,
    windowTitle: undefined,
  } as ToolKit['computer'],
  awareness: [tool('front_app'), tool('find_files')],
  screen,
})

const names = (skill: Parameters<typeof toolsForSkill>[0], k: ToolKit) =>
  toolsForSkill(skill, k, [tool('computer_snapshot')])
    .list()
    .map((t) => t.spec.name)

describe('the awareness set in every skill', () => {
  it('is offered to chat, code, research and computer', () => {
    const k = kit([])
    expect(names('chat', k)).toEqual(['get_time', 'web_search', 'front_app', 'find_files'])
    expect(names('code', k)).toEqual(['read_file', 'read_document', 'front_app', 'find_files'])
    expect(names('research', k)).toEqual(['web_search', 'read_document', 'front_app', 'find_files'])
    expect(names('computer', k)).toEqual(['computer_snapshot', 'front_app', 'find_files'])
  })

  it('adds look_at_screen to all of them only when the kit has it', () => {
    const k = kit([tool('look_at_screen')])
    for (const skill of ['chat', 'code', 'research', 'computer'] as const) {
      expect(names(skill, k)).toContain('look_at_screen')
      expect(names(skill, kit([]))).not.toContain('look_at_screen')
    }
  })
})

describe('memory tools and the prompt', () => {
  const memory = [tool('recall'), tool('read_note')]

  it('goes to chat, code and research, and not to computer', () => {
    expect(memoryToolsForSkill('chat', memory)).toBe(memory)
    expect(memoryToolsForSkill('code', memory)).toBe(memory)
    expect(memoryToolsForSkill('research', memory)).toBe(memory)
    expect(memoryToolsForSkill('computer', memory)).toEqual([])
  })

  it('tells the model about recall and remember only when it has them', () => {
    expect(promptForSkill('chat')).not.toContain('recall')
    const chat = promptForSkill('chat', true) ?? ''
    expect(chat).toContain('recall')
    expect(chat).toContain('remember')
    expect(promptForSkill('code', true)).toContain('recall')
    expect(promptForSkill('code', true)).toContain('working on code')
    expect(promptForSkill('research', true)).toContain('recall')
    expect(promptForSkill('computer', true)).not.toContain('recall')
    expect(promptForSkill('code')).not.toContain('recall')
  })
})

describe('what a chat is told about the web', () => {
  it('says it can search and read pages, and not to send the user to a browser', () => {
    const chat = promptForSkill('chat') ?? ''
    expect(chat).toContain('web_search')
    expect(chat).toContain('read_page')
    expect(chat).toContain('do not tell the user to open a browser')
    expect(chat).not.toContain('browser_open')
  })

  it('names the browser tools only when the browser is ready', () => {
    expect(promptForSkill('chat', false, true)).toContain('browser_open')
    expect(promptForSkill('chat', true, true)).toContain('recall')
  })
})
