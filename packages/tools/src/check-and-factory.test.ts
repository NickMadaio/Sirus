import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createToolRegistry, SirusError } from '@sirus/contracts'
import type { ExecFn } from '@sirus/platform'
import { useSandbox } from './__fixtures__/kit.js'
import { checkAfterEdit } from './check-after-edit.js'
import { createCodingTools, policyHints } from './index.js'

const sandbox = useSandbox()
const okExec: ExecFn = () => Promise.resolve({ code: 0, stdout: '', stderr: '' })

describe('checkAfterEdit', () => {
  it('runs node --check for JavaScript', async () => {
    const calls: (readonly string[])[] = []
    const exec: ExecFn = (_c, args) => {
      calls.push(args)
      return Promise.resolve({ code: 0, stdout: '', stderr: '' })
    }
    const report = await checkAfterEdit({ path: '/x/a.mjs', exec, testCommand: 'pnpm test' })
    expect(report).toMatchObject({
      status: 'ok',
      checker: 'node --check',
      suggestedCommands: ['pnpm test'],
    })
    expect(calls[0]).toEqual(['--check', '/x/a.mjs'])
  })

  it('reports syntax errors from node --check', async () => {
    const exec: ExecFn = () =>
      Promise.resolve({ code: 1, stdout: '', stderr: 'SyntaxError: bad\n' })
    expect(await checkAfterEdit({ path: 'a.js', exec })).toMatchObject({
      status: 'failed',
      message: 'SyntaxError: bad',
    })
  })

  it('really parses a JS file with the real node', async () => {
    const { workspace } = sandbox()
    const { nodeExec } = await import('@sirus/platform')
    await writeFile(join(workspace, 'ok.js'), 'const a = 1\n')
    await writeFile(join(workspace, 'bad.js'), 'const = \n')
    expect((await checkAfterEdit({ path: join(workspace, 'ok.js'), exec: nodeExec })).status).toBe(
      'ok',
    )
    expect((await checkAfterEdit({ path: join(workspace, 'bad.js'), exec: nodeExec })).status).toBe(
      'failed',
    )
  })

  it('suggests tsc when a tsconfig exists and says "no checker" otherwise', async () => {
    const { workspace, root } = sandbox()
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'tsconfig.json'), '{}')
    const found = await checkAfterEdit({
      path: join(workspace, 'src/a.ts'),
      exec: okExec,
      testCommand: 'pnpm test',
    })
    expect(found).toMatchObject({ status: 'skipped', checker: 'tsc' })
    expect(found.suggestedCommands[0]).toContain(`tsc --noEmit -p "${workspace}"`)
    expect(found.suggestedCommands[1]).toBe('pnpm test')
    const none = await checkAfterEdit({ path: join(root, 'checkpoints/a.ts'), exec: okExec })
    expect(none.message).toMatch(/no checker/)
  })

  it('skips other file types', async () => {
    expect(await checkAfterEdit({ path: 'a.py', exec: okExec })).toMatchObject({
      status: 'skipped',
      checker: 'none',
    })
    expect((await checkAfterEdit({ path: 'Makefile', exec: okExec })).message).toContain(
      'this file type',
    )
  })
})

describe('createCodingTools and policyHints', () => {
  it('returns every tool with honest tiers and registers cleanly', () => {
    const tools = createCodingTools(sandbox().deps())
    const summary = Object.fromEntries(
      tools.map((t) => [t.spec.name, `${t.tier}/${t.sideEffects}`]),
    )
    expect(summary).toEqual({
      read_file: 'auto/none',
      list_dir: 'auto/none',
      search_files: 'auto/none',
      edit_file: 'confirm/local',
      write_file: 'confirm/local',
      delete_paths: 'confirm/local',
      run_shell: 'confirm/local',
      clipboard_write: 'confirm/local',
      clipboard_restore: 'confirm/local',
      clipboard_read: 'confirm/local',
      read_document: 'auto/none',
    })
    expect(() => createToolRegistry(tools)).not.toThrow()
    for (const tool of tools)
      expect(tool.spec.description.split(/\s+/).length).toBeLessThanOrEqual(25)
  })

  it('passes shell options through', async () => {
    const { ctx, deps } = sandbox()
    const tools = createCodingTools(deps(), { extraEnvNames: ['X'], requirePolicyDecision: true })
    const shell = tools.find((t) => t.spec.name === 'run_shell')
    expect(await shell?.run({ command: 'echo hi' }, ctx())).toMatchObject({
      ok: false,
      error: { code: 'policy_denied' },
    })
  })

  it('maps every tool in policyHints to a real tool', () => {
    const names = new Set(createCodingTools(sandbox().deps()).map((t) => t.spec.name))
    const hinted = [
      ...policyHints.fileTools.map((h) => h.tool),
      ...policyHints.shellTools.map((h) => h.tool),
    ]
    for (const name of hinted) expect(names.has(name)).toBe(true)
    expect(policyHints.shellTools[0]).toMatchObject({ tool: 'run_shell', argName: 'command' })
    expect(policyHints.fileTools.filter((h) => h.write).map((h) => h.tool)).toEqual([
      'edit_file',
      'write_file',
      'delete_paths',
    ])
    expect(new SirusError('internal', 'x').code).toBe('internal')
  })
})
