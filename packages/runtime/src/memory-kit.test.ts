import { describe, expect, it } from 'vitest'
import type { ToolCall, ToolDefinition, TurnInput } from '@sirus/contracts'
import type { BrainHandle } from '@sirus/memory'
import { assemble } from './assemble.js'
import { createMemoryKit } from './memory-kit.js'
import type { BrainAccess } from './session-memory.js'

function access(readOnly = false, root = '/b'): BrainAccess {
  return { brain: { root, readOnly } as BrainHandle, writer: {} as BrainAccess['writer'] }
}

const kit = (options: Parameters<typeof createMemoryKit>[0]) =>
  createMemoryKit({ indexPath: ':memory:', ...options })
const namesOf = (tools: readonly ToolDefinition[]) => tools.map((t) => t.spec.name)

describe('the memory kit', () => {
  it('has no tools without a brain', async () => {
    expect(await kit({ dataDir: '/d' }).tools()).toEqual([])
    expect(
      await kit({ dataDir: '/d', brainSource: () => Promise.resolve(undefined) }).tools(),
    ).toEqual([])
  })

  it('offers the brain tools when there is one, and keeps them between turns', async () => {
    const memory = kit({ dataDir: '/d', brain: access() })
    const first = await memory.tools()
    expect(namesOf(first)).toEqual(['recall', 'remember', 'update_note', 'read_note'])
    expect(await memory.tools()).toBe(first)
    memory.close()
  })

  it('follows a brain source, and swaps tools when the brain changes', async () => {
    let current: BrainAccess | undefined = access(false, '/one')
    const memory = kit({ dataDir: '/d', brainSource: () => Promise.resolve(current) })
    const one = await memory.tools()
    current = access(false, '/two')
    expect(await memory.tools()).not.toBe(one)
    current = undefined
    expect(await memory.tools()).toEqual([])
  })

  it('offers only reading tools for a read-only brain', async () => {
    const tools = await kit({ dataDir: '/d', brain: access(true) }).tools()
    expect(namesOf(tools)).toEqual(['recall', 'read_note'])
  })

  it('never fails a turn when the brain cannot be opened', async () => {
    const memory = kit({ dataDir: '/d', brainSource: () => Promise.reject(new Error('gone')) })
    expect(await memory.tools()).toEqual([])
  })
})

describe('the policy and the memory tools', () => {
  it('asks before remember and update_note write, and lets recall and read_note run', async () => {
    const assembly = assemble(
      {
        runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
        dataDir: '/data',
        workspaceRoots: ['/work'],
        ddgs: false,
        search: {},
        keepAliveSeconds: 1800,
        allowColdLoad: false,
      },
      { env: { HOME: '/h' }, realpath: (p) => p },
    )
    const tools = await kit({ dataDir: '/d', brain: access() }).tools()
    const decide = async (name: string, args: Record<string, unknown>) => {
      const found = tools.find((t) => t.spec.name === name)
      if (found === undefined) throw new Error(`no ${name}`)
      return assembly.policy.decide({ id: 'c', name, arguments: args } satisfies ToolCall, found, {
        turnId: 't',
        cwd: '/work',
      } as unknown as TurnInput)
    }
    expect((await decide('update_note', { path: 'a.md', section: 'S', content: 'x' })).action).toBe(
      'ask',
    )
    expect((await decide('remember', { fact: 'likes tea' })).action).toBe('ask')
    expect((await decide('recall', { query: 'tea' })).action).toBe('run')
    expect((await decide('read_note', { path: 'a.md' })).action).toBe('run')
  })
})
