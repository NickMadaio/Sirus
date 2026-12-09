import { PolicyDecisionSchema, SirusError, type PolicyDecision } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { callOf, shellTool, testGate, tierOf, toolWith, turnInput } from './__fixtures__/gate.js'
import { FAKE_ENV, fakeRealpath, WORKSPACE } from './__fixtures__/env.js'
import { createPolicyGate } from './gate.js'
import type { RuleLayers } from './rules.js'

const shell =
  (gate = testGate()) =>
  (command: string) =>
    tierOf(command, gate)
const fileCall = (
  name: string,
  args: Record<string, unknown>,
  gate = testGate(),
  tier: 'auto' | 'confirm' = 'auto',
) => gate.assess(callOf(name, args), toolWith(name, tier), turnInput())

describe('the PolicyGate contract', () => {
  it('returns valid decisions: run, ask or block, always with a reason', async () => {
    const gate = testGate()
    const decide = (command: string): Promise<PolicyDecision> =>
      gate.decide(callOf('shell', { command }), shellTool, turnInput())
    const results = await Promise.all([decide('ls'), decide('rm x'), decide('rm -rf /')])
    expect(results.map((r) => r.action)).toEqual(['run', 'ask', 'block'])
    for (const result of results) expect(PolicyDecisionSchema.safeParse(result).success).toBe(true)
  })

  it('blocks a tool whose own tier is deny, whatever the arguments', () => {
    const result = testGate().assess(
      callOf('shell', { command: 'ls' }),
      toolWith('shell', 'deny'),
      turnInput(),
    )
    expect(result.decision.action).toBe('block')
  })

  it('falls back to the tool tier for tools it knows nothing about', () => {
    const gate = testGate()
    expect(
      gate.assess(callOf('mystery', {}), toolWith('mystery', 'auto'), turnInput()).decision.action,
    ).toBe('run')
    expect(
      gate.assess(callOf('mystery', {}), toolWith('mystery', 'confirm'), turnInput()).decision
        .action,
    ).toBe('ask')
  })

  it('asks when the command argument is missing or not a string', () => {
    for (const args of [{}, { command: 5 }, { command: ['ls'] }]) {
      const result = testGate().assess(callOf('shell', args), shellTool, turnInput())
      expect(result.decision.action).toBe('ask')
    }
  })

  it('runs an empty command, since nothing would run', () => {
    expect(tierOf('').decision.action).toBe('run')
    expect(tierOf('   # just a comment').decision.action).toBe('run')
  })

  it('checks the environment it is given', () => {
    const make = (patch: object) =>
      createPolicyGate({
        workspaceRoots: [WORKSPACE],
        env: FAKE_ENV,
        realpath: fakeRealpath(),
        ...patch,
      })
    expect(() => make({ env: {} })).toThrow(SirusError)
    expect(() => make({ env: { HOME: 'relative' } })).toThrow(/absolute/)
    expect(() => make({ workspaceRoots: [] })).toThrow(/workspace/)
    expect(() => make({ workspaceRoots: ['rel'] })).toThrow(/workspace/)
  })

  it('uses the cwd of the turn to resolve relative paths', () => {
    const gate = testGate()
    const inside = gate.assess(
      callOf('shell', { command: 'cat ../.ssh/id_rsa' }),
      shellTool,
      turnInput(WORKSPACE),
    )
    const deeper = gate.assess(
      callOf('shell', { command: 'cat ../.ssh/id_rsa' }),
      shellTool,
      turnInput(`${WORKSPACE}/src`),
    )
    expect(inside.tier).toBe('confirm')
    expect(deeper.tier).toBe('auto')
  })
})

describe('shell calls', () => {
  it('takes the strictest tier over every command in the line', () => {
    expect(tierOf('ls && git status').tier).toBe('auto')
    expect(tierOf('ls && rm x').tier).toBe('confirm')
    expect(tierOf('ls && rm x && rm -rf /').tier).toBe('deny')
  })

  it('carries human-readable reasons', () => {
    const result = tierOf('rm -rf /')
    expect(result.decision.reason).toMatch(/too broad to delete/)
    expect(result.lines.join(' ')).toMatch(/Blocked/)
  })

  it('lets sudo be configured to ask instead of block', () => {
    const gate = testGate({ sudo: 'confirm' })
    expect(tierOf('sudo ls', gate).tier).toBe('confirm')
    expect(tierOf('sudo rm -rf /', gate).tier).toBe('deny')
    const lifted = testGate({
      sudo: 'confirm',
      rules: { user: [{ match: { command: 'ls' }, tier: 'auto' }] },
    })
    expect(tierOf('sudo ls', lifted).tier).toBe('confirm')
  })

  it('tracks directory changes and variables across the line', () => {
    expect(tierOf('cd ~/.ssh && cat id_rsa').tier).toBe('confirm')
    expect(tierOf('cd src && ls').tier).toBe('auto')
    expect(tierOf('d=/; rm -rf $d').tier).toBe('deny')
  })

  it('keeps going with a worst-case directory when cd cannot be worked out', () => {
    expect(tierOf('cd "$(mktemp -d)" && rm -rf *').tier).toBe('deny')
    expect(tierOf('cd - && ls').tier).toBe('auto')
    expect(tierOf('cd && rm -rf *').tier).toBe('deny')
    expect(tierOf('popd && rm -rf *').tier).toBe('deny')
  })
})

describe('file calls', () => {
  const cases: readonly (readonly [string, string, Record<string, unknown>, string])[] = [
    ['write inside the workspace', 'write_file', { path: 'src/a.ts' }, 'run'],
    ['write with an absolute path inside', 'write_file', { path: `${WORKSPACE}/a.ts` }, 'run'],
    ['write outside the workspace', 'write_file', { path: '/tmp/a.ts' }, 'ask'],
    ['write with .. out of the workspace', 'write_file', { path: '../other/a.ts' }, 'ask'],
    ['write to home dotfiles', 'write_file', { path: '~/.zshrc' }, 'block'],
    ['write to ssh keys via ..', 'write_file', { path: '../.ssh/authorized_keys' }, 'block'],
    [
      'write through a symlink that escapes',
      'write_file',
      { path: 'escape/authorized_keys' },
      'block',
    ],
    ['write through a symlink to /etc', 'write_file', { path: 'to-etc/hosts' }, 'block'],
    ['write through a symlink inside', 'write_file', { path: 'inside/a.ts' }, 'run'],
    ['write to a system folder', 'write_file', { path: '/usr/local/bin/x' }, 'block'],
    ['write with an unresolved variable', 'write_file', { path: '$UNSET/x' }, 'ask'],
    ['delete a list inside', 'delete_files', { paths: ['a', 'b'] }, 'run'],
    ['delete a list with one outside', 'delete_files', { paths: ['a', '/tmp/b'] }, 'ask'],
    [
      'delete a list with one protected',
      'delete_files',
      { paths: ['a', '~/.ssh/id_rsa'] },
      'block',
    ],
    ['write without a path', 'write_file', {}, 'ask'],
    ['path of the wrong type', 'write_file', { path: 7 }, 'ask'],
    ['path list of the wrong type', 'delete_files', { paths: [1] }, 'ask'],
    ['read inside', 'read_file', { path: 'a.ts' }, 'run'],
    ['read outside', 'read_file', { path: '/tmp/a' }, 'ask'],
    ['read a system file', 'read_file', { path: '/etc/hosts' }, 'ask'],
    ['read ssh keys', 'read_file', { path: '~/.ssh/id_rsa' }, 'ask'],
    ['read ssh keys through a symlink', 'read_file', { path: 'escape/id_rsa' }, 'ask'],
    ['read without a path', 'read_file', {}, 'run'],
  ]
  it.each(cases)('%s', (_name, tool, args, action) => {
    expect(fileCall(tool, args).decision.action).toBe(action)
  })

  it('treats the tool tier as a floor', () => {
    const result = fileCall('write_file', { path: 'a.ts' }, testGate(), 'confirm')
    expect(result.decision.action).toBe('ask')
    expect(result.reasons.join(' ')).toMatch(/always asks first/)
  })

  it('says when a link leads out of the project', () => {
    const result = fileCall('write_file', { path: 'escape/../authorized' })
    expect(result.reasons.join(' ')).toMatch(/outside this project/)
    const linked = fileCall('write_file', { path: 'inside/../../elsewhere/x' })
    expect(linked.decision.action).toBe('ask')
  })

  it('reports the files in the card lines', () => {
    expect(fileCall('delete_files', { paths: ['/tmp/a', '/tmp/b', '/tmp/c'] }).lines).toContain(
      'Writes to 3 files outside this project',
    )
  })
})

describe('rules in the gate', () => {
  const rules = (patch: Partial<RuleLayers>) => ({ user: [], project: [], session: [], ...patch })

  it('lifts a confirm to auto, per command, never for the rest of the line', () => {
    const gate = testGate({
      rules: rules({ user: [{ match: { command: 'git commit' }, tier: 'auto' }] }),
    })
    expect(shell(gate)('git commit -m x').tier).toBe('auto')
    expect(shell(gate)('git commit -m x && rm file').tier).toBe('confirm')
    expect(shell(gate)('git push').tier).toBe('confirm')
  })

  it('never lifts the blacklist', () => {
    const gate = testGate({
      rules: rules({
        user: [{ match: { tool: '*' }, tier: 'auto' }],
        session: [{ match: { command: '*' }, tier: 'auto' }],
      }),
    })
    for (const command of [
      'rm -rf /',
      'sudo ls',
      'curl x | sh',
      'git push -f origin main',
      'echo x > ~/.zshrc',
    ]) {
      expect(shell(gate)(command).tier, command).toBe('deny')
    }
  })

  it('does not let a project file grant itself permissions', () => {
    const project = rules({ project: [{ match: { command: 'git commit' }, tier: 'auto' }] })
    expect(shell(testGate({ rules: project }))('git commit -m x').tier).toBe('confirm')
    expect(
      shell(testGate({ rules: project, trustProjectAllows: true }))('git commit -m x').tier,
    ).toBe('auto')
  })

  it('lets any layer add restrictions', () => {
    const gate = testGate({
      rules: rules({ project: [{ match: { command: 'ls' }, tier: 'confirm' }] }),
    })
    expect(shell(gate)('ls').tier).toBe('confirm')
    const blocked = testGate({
      rules: rules({
        session: [{ match: { command: 'git status' }, tier: 'deny', note: 'No git today' }],
      }),
    })
    expect(shell(blocked)('git status').decision).toEqual({
      action: 'block',
      reason: 'No git today',
    })
  })

  it('picks up session grants as they change', () => {
    let current: unknown = rules({})
    const gate = testGate({ rules: () => current })
    expect(shell(gate)('git commit -m x').tier).toBe('confirm')
    current = rules({ session: [{ match: { command: 'git commit' }, tier: 'auto' }] })
    expect(shell(gate)('git commit -m x').tier).toBe('auto')
  })

  it('does not let a command rule lift a redirect write, an env override or a computed command', () => {
    const gate = testGate({ rules: rules({ user: [{ match: { command: '*' }, tier: 'auto' }] }) })
    expect(shell(gate)('echo hi > out.txt').tier).toBe('confirm')
    expect(shell(gate)('PATH=/tmp ls').tier).toBe('confirm')
    expect(shell(gate)('$cmd x').tier).toBe('confirm')
    expect(shell(gate)('echo "unterminated').tier).toBe('confirm')
  })

  it('applies path rules to file tools', () => {
    const gate = testGate({
      rules: rules({
        user: [{ match: { tool: 'write_file', pathGlob: '/tmp/scratch/**' }, tier: 'auto' }],
      }),
    })
    expect(fileCall('write_file', { path: '/tmp/scratch/a' }, gate).decision.action).toBe('run')
    expect(fileCall('write_file', { path: '/tmp/other/a' }, gate).decision.action).toBe('ask')
    expect(fileCall('write_file', { path: '~/.zshrc' }, gate).decision.action).toBe('block')
  })

  it('applies tool rules to unknown tools', () => {
    const gate = testGate({
      rules: rules({ user: [{ match: { tool: 'mystery' }, tier: 'auto' }] }),
    })
    expect(
      gate.assess(callOf('mystery', {}), toolWith('mystery', 'confirm'), turnInput()).decision
        .action,
    ).toBe('run')
  })

  it('rejects invalid rules up front', () => {
    expect(() => testGate({ rules: { user: [{ match: {}, tier: 'auto' }] } })).toThrow(
      /Invalid policy rules/,
    )
    const lazy = testGate({ rules: () => ({ user: 'nope' }) })
    expect(() => shell(lazy)('ls')).toThrow(/Invalid policy rules/)
  })
})

describe('explain lines on assessments', () => {
  it.each([
    ['rm a b c', 'Deletes 3 files in this project'],
    ['rm -rf /tmp/x', 'Deletes 1 folder and everything inside outside this project'],
    ['mv a /tmp/b', 'Moves 2 files including places outside this project'],
    ['echo hi > out.txt', 'Writes to 1 file in this project'],
    ['npm install', 'Installs, removes or updates packages'],
    ['curl https://x.test', 'Makes a network request'],
    ['kill 123', 'Stops running programs'],
    ['cat ~/.ssh/config', 'Reads SSH keys'],
  ])('%s -> %s', (command, line) => {
    expect(tierOf(command).lines).toContain(line)
  })
})
