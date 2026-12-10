import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AskRequest, TurnEvent } from '@sirus/contracts'
import { parseArgs } from './args.js'
import { loadCoreConfig, resolveDataDir } from './config.js'
import { DEFAULT_FLOORS, categoriesOf } from './floors.js'
import { payloadFor } from './task-engine.js'
import { applyEvent, lineFor } from './task-events.js'
import { createFileTaskStore, createMemoryTaskStore } from './task-store.js'
import type { TaskEntry } from './task-types.js'
import { answerFromResponses, inputRequestsFor } from './tasks-extension.js'
import { pageEvents } from './views.js'
import { RunTaskArgsSchema, toStartInput } from './tools-task.js'

const dirs: string[] = []
const tempDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'sirus-mcp-unit-'))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

const STAMP = '2026-12-09T10:00:00.000Z'
const base = { turnId: 't1', ts: STAMP }
const entry = (): TaskEntry => ({
  version: 1,
  record: {
    taskId: 'task_1',
    turnId: 't1',
    state: 'working',
    lastSeq: -1,
    createdAt: STAMP,
    updatedAt: STAMP,
  },
  sessionId: 's1',
  prompt: 'p',
  mode: 'poll',
  lines: [],
  lineTotal: 0,
})

describe('parseArgs', () => {
  it('reads the data dir and floors, and refuses what it does not know', () => {
    expect(parseArgs([])).toEqual({ dataDir: undefined, floors: DEFAULT_FLOORS, help: false })
    expect(parseArgs(['--data-dir', '/d', '--floors', 'spend, outgoing,'])).toEqual({
      dataDir: '/d',
      floors: ['spend', 'outgoing'],
      help: false,
    })
    expect(parseArgs(['--help']).help).toBe(true)
    expect(() => parseArgs(['--data-dir'])).toThrow(/needs a value/)
    expect(() => parseArgs(['--floors', '--help'])).toThrow(/needs a value/)
    expect(() => parseArgs(['--nope'])).toThrow(/unknown option/)
  })
})

describe('loadCoreConfig', () => {
  it('uses defaults without a settings file and never sets rules', async () => {
    const dir = await tempDir()
    const config = await loadCoreConfig(dir, { OLLAMA_HOST: 'box:1234', SIRUS_BRAVE_API_KEY: 'k' })
    expect(config.runtime).toEqual({ kind: 'ollama', baseUrl: 'http://box:1234' })
    expect(config.workspaceRoots).toEqual([join(dir, 'workspace')])
    expect(config.search).toEqual({ braveApiKey: 'k' })
    expect('rules' in config).toBe(false)
  })

  it("reads the app's saved settings, and ignores a broken file", async () => {
    const dir = await tempDir()
    await writeFile(
      join(dir, 'settings.json'),
      JSON.stringify({
        runtime: { kind: 'openai-compatible', baseUrl: 'http://h:1/v1' },
        defaultModel: 'm',
        workspaceRoots: ['/w', ''],
        search: { searxngUrl: 'http://s', ddgs: false },
      }),
    )
    const config = await loadCoreConfig(dir, { SIRUS_OPENAI_API_KEY: 'sk' })
    expect(config).toMatchObject({
      runtime: { kind: 'openai-compatible', baseUrl: 'http://h:1/v1', apiKey: 'sk' },
      defaultModel: 'm',
      workspaceRoots: ['/w'],
      searxngUrl: 'http://s',
      ddgs: false,
    })
    await writeFile(join(dir, 'settings.json'), '{nope')
    expect((await loadCoreConfig(dir, {})).runtime.kind).toBe('ollama')
  })

  it('finds the data dir from SIRUS_HOME or the platform default', () => {
    expect(resolveDataDir('/x', {})).toBe('/x')
    expect(resolveDataDir(undefined, { SIRUS_HOME: '/h' })).toBe('/h')
    expect(resolveDataDir('', { SIRUS_HOME: '/h' })).toBe('/h')
  })
})

describe('floors', () => {
  it('reads a named category, else the words', () => {
    const item = (label: string, detail?: string) => ({
      id: 'i',
      label,
      risk: 'low' as const,
      ...(detail === undefined ? {} : { detail }),
    })
    expect(categoriesOf({ ...item('x'), category: 'spend' } as never)).toEqual(['spend'])
    expect(categoriesOf(item('Buy a ticket'))).toEqual(['spend'])
    expect(categoriesOf(item('Post it', 'uploads a file'))).toEqual(['outgoing'])
    expect(categoriesOf(item('chmod 777 a'))).toEqual(['permission'])
    expect(categoriesOf(item('Read notes'))).toEqual([])
  })
})

describe('task events', () => {
  const approval: TurnEvent = {
    ...base,
    seq: 3,
    type: 'approval.request',
    request: { id: 'c', title: 'T', summary: '', items: [{ id: 'a', label: 'A', risk: 'low' }] },
  }

  it('keeps no diff in the saved pending card', () => {
    const withDiff: TurnEvent = {
      ...approval,
      request: {
        id: 'c',
        title: 'T',
        summary: '',
        items: [{ id: 'a', label: 'A', risk: 'low', diff: '+private note text' }],
      },
    }
    const next = applyEvent(entry(), withDiff, STAMP)
    expect(JSON.stringify(next.record)).not.toContain('private note text')
    expect(next.record.pending?.kind).toBe('approval')
  })

  it('words each event for a poller', () => {
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'plan.proposed',
        plan: {
          steps: [{ id: 's', title: 't', status: 'pending' }],
          risk: 'low',
          waitsForApproval: false,
        },
      }),
    ).toBe('plan: 1 steps')
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'step.finished',
        stepId: 's',
        status: 'failed',
        summary: 'why',
      }),
    ).toBe('step failed: why')
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'context.compacted',
        numCtx: 4096,
        tokensBefore: 3000,
        tokensAfter: 900,
        condensedToolOutputs: 0,
        turnsFrom: 1,
        turnsTo: 20,
      }),
    ).toContain('turns 1–20 summarized')
    expect(lineFor({ ...base, seq: 0, type: 'step.finished', stepId: 's', status: 'done' })).toBe(
      'step done',
    )
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'tool.call',
        callId: 'c',
        name: 'x',
        label: 'Read a',
        args: {},
      }),
    ).toBe('tool: Read a')
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'tool.result',
        callId: 'c',
        status: 'ok',
        summary: 's',
        untrusted: false,
        durationMs: 1,
      }),
    ).toBeUndefined()
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'tool.result',
        callId: 'c',
        status: 'denied',
        summary: 'no',
        untrusted: false,
        durationMs: 1,
      }),
    ).toBe('tool denied: no')
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'question',
        question: { id: 'q', prompt: 'Which?', freeText: true },
      }),
    ).toBe('question: Which?')
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'subtask.started',
        subtaskId: 'k',
        title: 'sub',
        model: { provider: 'p', name: 'm' },
      }),
    ).toBe('subtask: sub')
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'subtask.finished',
        subtaskId: 'k',
        state: 'done',
        summary: 'ok',
      }),
    ).toBe('subtask done: ok')
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'artifact',
        artifact: { id: 'a', kind: 'file', title: 'f', location: 'f' },
      }),
    ).toBe('artifact: f')
    expect(
      lineFor({
        ...base,
        seq: 0,
        type: 'error',
        error: { code: 'internal', message: 'bad', retryable: false },
        recoverable: true,
      }),
    ).toBe('error: bad')
    expect(lineFor({ ...base, seq: 0, type: 'turn.state', state: 'working' })).toBeUndefined()
    expect(lineFor(approval)).toBe('approval needed: T')
  })

  it('tracks a question, a plan and the end of a cancelled turn', () => {
    const asked = applyEvent(
      entry(),
      {
        ...base,
        seq: 1,
        type: 'question',
        question: { id: 'q', prompt: 'Which?', freeText: true },
      },
      STAMP,
    )
    expect(asked.record.state).toBe('waiting_input')
    const answered = applyEvent(
      asked,
      {
        ...base,
        seq: 2,
        type: 'question.answered',
        answer: { questionId: 'q', text: 'x', source: 'user' },
      },
      STAMP,
    )
    expect(answered.record.state).toBe('working')
    expect(answered.record.pending).toBeUndefined()
    const planned = applyEvent(
      answered,
      {
        ...base,
        seq: 3,
        type: 'plan.updated',
        plan: {
          steps: [
            { id: 'a', title: 'a', status: 'done' },
            { id: 'b', title: 'b', status: 'pending' },
          ],
          risk: 'low',
          waitsForApproval: false,
        },
      },
      STAMP,
    )
    expect(planned.record.progress).toEqual({ done: 1, total: 2 })
    const waiting = applyEvent(
      planned,
      { ...base, seq: 4, type: 'turn.state', state: 'waiting_approval' },
      STAMP,
    )
    expect(waiting.record.state).toBe('working')
    const paused = applyEvent(
      planned,
      { ...base, seq: 4, type: 'turn.state', state: 'paused' },
      STAMP,
    )
    expect(paused.record.state).toBe('paused')
    const cancelled = applyEvent(
      planned,
      { ...base, seq: 5, type: 'turn.state', state: 'cancelled' },
      STAMP,
    )
    expect(cancelled.record.state).toBe('cancelled')
  })

  it('never ends a task done without a result or failed without an error', () => {
    const done = applyEvent(entry(), { ...base, seq: 1, type: 'turn.state', state: 'done' }, STAMP)
    expect(done.record.state).toBe('failed')
    expect(done.record.error?.message).toMatch(/without a result/)
    const failed = applyEvent(
      entry(),
      { ...base, seq: 1, type: 'turn.state', state: 'failed', reason: 'because' },
      STAMP,
    )
    expect(failed.record.error?.message).toBe('because')
    const plain = applyEvent(
      entry(),
      { ...base, seq: 1, type: 'turn.state', state: 'failed' },
      STAMP,
    )
    expect(plain.record.error?.message).toBe('The turn failed.')
  })

  it('keeps only the newest lines', () => {
    let current = entry()
    for (let index = 0; index < 55; index += 1) {
      current = applyEvent(
        current,
        { ...base, seq: index, type: 'progress.note', text: `n${String(index)}` },
        STAMP,
      )
    }
    expect(current.lines).toHaveLength(40)
    expect(current.lineTotal).toBe(55)
    expect(current.lines.at(-1)).toBe('n54')
  })
})

describe('answers', () => {
  const card: AskRequest = {
    kind: 'approval',
    request: {
      id: 'c1',
      title: 'T',
      summary: '',
      items: [
        { id: 'a', label: 'A', risk: 'low' },
        { id: 'b', label: 'B', risk: 'low' },
      ],
    },
  }
  const question: AskRequest = {
    kind: 'question',
    question: { id: 'q1', prompt: 'Which?', choices: [{ id: 'x', label: 'Ex' }], freeText: true },
  }

  it('builds the core payload for a card, a confirmation and a question', () => {
    expect(payloadFor(card, { askId: 'c1', itemIds: ['a'] })).toEqual({
      kind: 'approval',
      askId: 'c1',
      decision: 'partial',
      itemIds: ['a'],
    })
    expect(payloadFor(card, { askId: 'c1', text: 'no' })).toEqual({
      kind: 'approval',
      askId: 'c1',
      text: 'no',
    })
    expect(payloadFor(card, { askId: 'c1.confirm', choice: 'yes' })).toEqual({
      kind: 'question',
      askId: 'c1.confirm',
      choice: 'yes',
    })
    expect(payloadFor(question, { askId: 'q1', text: 'hi' })).toEqual({
      kind: 'question',
      askId: 'q1',
      text: 'hi',
    })
    expect(payloadFor(undefined, { askId: 'q1' })).toEqual({ kind: 'question', askId: 'q1' })
  })

  it('turns tasks/update responses into verdicts, failing closed', () => {
    expect(Object.keys(inputRequestsFor(card))).toEqual(['a', 'b'])
    expect(Object.keys(inputRequestsFor(question))).toEqual(['answer'])
    const responses = {
      a: { action: 'accept', content: { approve: true } },
      b: { action: 'decline' },
    }
    expect(answerFromResponses(card, responses)).toEqual({
      askId: 'c1',
      decision: 'partial',
      itemIds: ['a'],
    })
    expect(answerFromResponses(card, {})).toEqual({ askId: 'c1', decision: 'partial', itemIds: [] })
    expect(
      answerFromResponses(question, { answer: { action: 'accept', content: { answer: 'Ex' } } }),
    ).toEqual({ askId: 'q1', choice: 'x' })
    expect(
      answerFromResponses(question, {
        answer: { action: 'accept', content: { answer: 'free words' } },
      }),
    ).toEqual({ askId: 'q1', text: 'free words' })
    expect(answerFromResponses(question, {})).toEqual({ askId: 'q1', text: 'no answer' })
  })
})

describe('task stores', () => {
  it('refuses ids that could leave the folder, skips bad files, and lists good ones', async () => {
    const dir = await tempDir()
    const store = createFileTaskStore(dir)
    await expect(store.load('../x')).rejects.toThrow(/not a task id/)
    expect(await store.list()).toEqual([])
    expect(await store.load('task_absent')).toBeUndefined()
    await store.save({ ...entry(), record: { ...entry().record, taskId: 'task_good' } })
    await mkdir(join(dir, 'mcp-tasks'), { recursive: true })
    await writeFile(join(dir, 'mcp-tasks', 'task_bad.json'), '{"nope":1}')
    await writeFile(join(dir, 'mcp-tasks', 'other.json'), '{}')
    expect([...(await store.list())].sort()).toEqual(['task_bad', 'task_good'])
    expect((await store.load('task_good'))?.record.taskId).toBe('task_good')
    expect(await store.load('task_bad')).toBeUndefined()
  })

  it('keeps entries in memory', async () => {
    const store = createMemoryTaskStore()
    await store.save(entry())
    expect(await store.list()).toEqual(['task_1'])
    expect((await store.load('task_1'))?.sessionId).toBe('s1')
  })
})

describe('pageEvents', () => {
  it('returns an empty page past the end', () => {
    expect(pageEvents([], 5)).toEqual({ events: [], nextSeq: 5, total: 0, truncated: false })
  })
})

describe('stderr logger', () => {
  it('writes to stderr and never to stdout', async () => {
    const { stderrLogger } = await import('./logger.js')
    const out: string[] = []
    const spyErr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      out.push(String(chunk))
      return true
    })
    const spyOut = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    stderrLogger.info('hello')
    stderrLogger.error('bad')
    spyErr.mockRestore()
    expect(spyOut).not.toHaveBeenCalled()
    spyOut.mockRestore()
    expect(out).toEqual(['sirus-mcp: hello\n', 'sirus-mcp: error: bad\n'])
  })
})

describe('the permission mode of a task', () => {
  it('is optional and may only tighten: ask, smart or plan', () => {
    expect(RunTaskArgsSchema.safeParse({ prompt: 'x' }).success).toBe(true)
    for (const permissionMode of ['ask', 'smart', 'plan']) {
      expect(RunTaskArgsSchema.safeParse({ prompt: 'x', permissionMode }).success).toBe(true)
    }
    expect(RunTaskArgsSchema.safeParse({ prompt: 'x', permissionMode: 'yolo' }).success).toBe(false)
  })

  it.each(['edits', 'auto'])('rejects %s with a clear message', (permissionMode) => {
    const result = RunTaskArgsSchema.safeParse({ prompt: 'x', permissionMode })
    expect(result.success).toBe(false)
    expect(JSON.stringify(result.error?.issues)).toContain('Only the owner can pick edits or auto')
  })

  it('goes into the engine start input', () => {
    const args = RunTaskArgsSchema.parse({ prompt: 'x', permissionMode: 'plan' })
    expect(toStartInput(args, 'blocking')).toMatchObject({ permissionMode: 'plan' })
  })
})
