import type { ToolCall, ToolDefinition, TurnInput } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { assemble, dataProtectedPaths } from './assemble.js'

const HOME = '/Users/tester'
const DATA = `${HOME}/Library/Application Support/SIRUS`
const WORKSPACE = `${HOME}/SIRUS Workspace`

function setup() {
  const assembly = assemble(
    {
      runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
      dataDir: DATA,
      workspaceRoots: [WORKSPACE],
      ddgs: false,
      search: {},
      keepAliveSeconds: 1800,
      allowColdLoad: false,
    },
    { env: { HOME }, realpath: (path) => path },
  )
  const tool = (name: string): ToolDefinition => {
    const found = [...assembly.kit.coding, ...assembly.kit.web].find((t) => t.spec.name === name)
    if (found === undefined) throw new Error(`no tool ${name}`)
    return found
  }
  const decide = (name: string, args: Record<string, unknown>) =>
    assembly.policy.decide({ id: 'c1', name, arguments: args } satisfies ToolCall, tool(name), {
      turnId: 't1',
      cwd: WORKSPACE,
    } as unknown as TurnInput)
  return { assembly, decide }
}

describe('the assembled policy', () => {
  it('asks (does not block) for writes into the default workspace', async () => {
    const { decide } = setup()
    expect(
      (await decide('write_file', { path: `${WORKSPACE}/notes.md`, content: 'x' })).action,
    ).toBe('ask')
  })

  it('blocks writes to SIRUS data files and asks before reading them', async () => {
    const { decide } = setup()
    for (const entry of [
      'settings.json',
      'server.json',
      'sessions/a.json',
      'checkpoints/x',
      'trash/y',
      'mcp-tasks/z',
    ]) {
      const path = `${DATA}/${entry}`
      expect((await decide('write_file', { path, content: '{}' })).action).toBe('block')
      expect((await decide('read_file', { path })).action).toBe('ask')
    }
  })

  it('protects exactly the named entries of the data folder', () => {
    expect(dataProtectedPaths('/d').map((p) => p.path)).toEqual([
      '/d/server.json',
      '/d/settings.json',
      '/d/sessions',
      '/d/projects.json',
      '/d/checkpoints',
      '/d/trash',
      '/d/mcp-tasks',
      '/d/computer-grants.json',
      '/d/helpers',
      '/d/browser',
    ])
  })

  it('asks before reading anything outside the workspace', async () => {
    const { decide } = setup()
    expect((await decide('read_file', { path: `${WORKSPACE}/a.md` })).action).toBe('run')
    const outside = await decide('read_document', { path: `${HOME}/Documents/taxes.pdf` })
    expect(outside.action).toBe('ask')
    expect(outside.lines).toContain('Reads a file outside your workspace')
  })

  it('asks for a read_page address that did not come from the user or a search', async () => {
    const { assembly, decide } = setup()
    const url = 'https://example.com/a'
    expect((await decide('read_page', { url })).action).toBe('ask')
    assembly.provenance.begin('t1', 'hello')
    assembly.provenance.noteSearchResults('t1', [url])
    expect((await decide('read_page', { url })).action).toBe('run')
    const long = await decide('read_page', { url: `${url}?q=${'a'.repeat(600)}` })
    expect(long.action).toBe('ask')
  })
})
