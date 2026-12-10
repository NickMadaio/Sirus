import type { PermissionMode, ToolCall, ToolDefinition, TurnInput } from '@sirus/contracts'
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
  const decideIn = (mode: PermissionMode, name: string, args: Record<string, unknown>) =>
    assembly
      .scoped({ roots: [WORKSPACE], confined: false })
      .policyFor(mode)
      .decide({ id: 'c1', name, arguments: args } satisfies ToolCall, tool(name), {
        turnId: 't1',
        cwd: WORKSPACE,
      } as unknown as TurnInput)
  const decide = (name: string, args: Record<string, unknown>) => decideIn('smart', name, args)
  return { assembly, decide, decideIn }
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

  it('asks about an address the model made up in every mode but auto', async () => {
    const { decideIn } = setup()
    const url = 'https://example.com/made-up'
    for (const mode of ['ask', 'smart', 'edits', 'plan'] as const) {
      const decision = await decideIn(mode, 'read_page', { url })
      expect(decision.action).toBe('ask')
      expect(decision.lines).toContain(
        'This address came from page content, not from you or a search',
      )
    }
    expect((await decideIn('auto', 'read_page', { url })).action).toBe('run')
  })

  it('never asks about an address the user typed, in the modes that do not ask every time', async () => {
    const { assembly, decideIn } = setup()
    const url = 'https://example.com/typed'
    assembly.provenance.begin('t1', `please read ${url}`)
    for (const mode of ['smart', 'edits', 'plan', 'auto'] as const) {
      expect((await decideIn(mode, 'read_page', { url })).action).toBe('run')
    }
    expect((await decideIn('ask', 'read_page', { url })).action).toBe('ask')
  })

  it('never asks about an address an earlier search or page showed, in smart, edits and auto', async () => {
    const { assembly, decideIn } = setup()
    const url = 'https://example.com/from-results'
    assembly.provenance.begin('t1', 'hello')
    assembly.provenance.noteSearchResults('t1', [url])
    for (const mode of ['smart', 'edits', 'auto'] as const) {
      expect((await decideIn(mode, 'read_page', { url })).action).toBe('run')
    }
    expect((await decideIn('ask', 'read_page', { url })).action).toBe('ask')
  })

  it('still asks about a long, encoded-looking address in every mode that reads', async () => {
    const { decide, decideIn } = setup()
    const long = { url: `https://example.com/a?q=${'a'.repeat(600)}` }
    expect((await decide('read_page', long)).action).toBe('ask')
    expect((await decideIn('auto', 'read_page', long)).action).toBe('ask')
  })

  it('applies the chat mode to changes: edits runs them, plan blocks them, protected paths stay blocked', async () => {
    const { decideIn } = setup()
    const inside = { path: `${WORKSPACE}/notes.md`, content: 'x' }
    expect((await decideIn('smart', 'write_file', inside)).action).toBe('ask')
    expect((await decideIn('edits', 'write_file', inside)).action).toBe('run')
    expect((await decideIn('auto', 'write_file', inside)).action).toBe('run')
    expect((await decideIn('plan', 'write_file', inside)).action).toBe('block')
    const protectedPath = { path: `${DATA}/settings.json`, content: '{}' }
    for (const mode of ['ask', 'smart', 'edits', 'plan', 'auto'] as const) {
      expect((await decideIn(mode, 'write_file', protectedPath)).action).toBe('block')
    }
  })

  it('never runs a change outside the workspace in edits or auto', async () => {
    const { decideIn } = setup()
    const outside = { path: `${HOME}/Documents/x.md`, content: 'x' }
    for (const mode of ['edits', 'auto'] as const) {
      expect((await decideIn(mode, 'write_file', outside)).action).toBe('ask')
    }
  })

  it('reads outside the workspace still ask in auto', async () => {
    const { decideIn } = setup()
    const outside = await decideIn('auto', 'read_document', { path: `${HOME}/Documents/taxes.pdf` })
    expect(outside.action).toBe('ask')
  })
})
