import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Ask, AskRequest, AskResponse } from '@sirus/contracts'
import { call, collect, createTestCore, finalOf, say } from './testing/harness.js'

const approveAll: Ask = (request: AskRequest): Promise<AskResponse> => {
  if (request.kind !== 'approval') throw new Error('unexpected question')
  const { id, items } = request.request
  return Promise.resolve({
    kind: 'verdict',
    verdict: {
      requestId: id,
      decision: 'approve_all',
      itemVerdicts: items.map((i) => ({ itemId: i.id, approved: true })),
      source: 'user',
    },
  })
}

const BUGGY = 'export function add(a, b) {\n  return a - b\n}\n'
const TEST = [
  "import test from 'node:test'",
  "import assert from 'node:assert/strict'",
  "import { add } from './add.mjs'",
  "test('adds', () => { assert.equal(add(2, 3), 5) })",
  '',
].join('\n')

describe('M3: fix a bug in a sample repo', () => {
  it('reads, edits, runs the test (approved) and the test passes', async () => {
    const t = await createTestCore({
      script: [
        call('r1', 'read_file', { path: 'add.mjs' }),
        call('e1', 'edit_file', {
          path: 'add.mjs',
          edits: [{ search: 'return a - b', replace: 'return a + b' }],
        }),
        call('s1', 'run_shell', { command: 'node --test add.test.mjs' }),
        say('Fixed: add now adds.'),
      ],
    })
    await writeFile(join(t.workspace, 'add.mjs'), BUGGY)
    await writeFile(join(t.workspace, 'add.test.mjs'), TEST)
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, {
      text: 'The test fails. Find and fix the bug.',
      skill: 'code',
      ask: approveAll,
    })
    const events = await collect(turn.events)
    expect(finalOf(events).ending).toBe('answered')
    expect(await readFile(join(t.workspace, 'add.mjs'), 'utf8')).toContain('a + b')
    const shell = events.find((e) => e.type === 'tool.result' && e.callId === 's1')
    expect(shell).toMatchObject({ status: 'ok' })
    const asked = events.filter((e) => e.type === 'approval.request')
    expect(asked.length).toBeGreaterThanOrEqual(1)
    const requests = t.provider.requests()
    const shellResult = requests[3]?.messages.at(-1)?.content ?? ''
    expect(shellResult).toContain('exit code: 0')
    // The session keeps the whole exchange for the next turn.
    const saved = await t.core.sessions.get(session.id)
    expect(saved.events.some((e) => e.type === 'final')).toBe(true)
    await t.core.undo(turn.turnId)
    expect(await readFile(join(t.workspace, 'add.mjs'), 'utf8')).toBe(BUGGY)
  })

  it('puts a fix on the clipboard, and the old clipboard can be restored', async () => {
    let board = 'old clipboard text'
    const t = await createTestCore({
      script: [
        call('w1', 'clipboard_write', { text: 'return a + b' }),
        call('w2', 'clipboard_restore', {}),
        say('Done.'),
      ],
      exec: (command, _args, options) => {
        if (command === 'pbcopy' || command === 'wl-copy' || command === 'xclip') {
          if (options?.input !== undefined) board = options.input
          return Promise.resolve({ code: 0, stdout: '', stderr: '' })
        }
        return Promise.resolve({ code: 0, stdout: board, stderr: '' })
      },
      deps: { os: { platform: 'darwin', homeDir: '/nowhere' } },
    })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, {
      text: 'Put the fix on my clipboard',
      skill: 'code',
      ask: approveAll,
    })
    const events = await collect(turn.events)
    expect(finalOf(events).ending).toBe('answered')
    const writes = t.execCalls.filter((c) => c[0] === 'pbcopy')
    expect(writes).toHaveLength(2)
    expect(board).toBe('old clipboard text')
  })
})
