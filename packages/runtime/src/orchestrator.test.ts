import { describe, expect, it } from 'vitest'
import type { Ask, AskRequest, AskResponse, TurnEvent } from '@sirus/contracts'
import { checkTurnStream } from '@sirus/contracts'
import { join } from 'node:path'
import { sampleProfile } from '@sirus/contracts/testing'
import { PROBE_VERSION, createProfileStore } from '@sirus/models'
import { loadedModel, modelInfo } from './testing/models.js'
import {
  call,
  collect,
  createTestCore,
  finalOf,
  say,
  type TestCoreOptions,
} from './testing/harness.js'

const BIG = modelInfo('big:27b', { digest: 'sha256-big', parameterSize: '27B', sizeBytes: 17e9 })
const MID = modelInfo('mid:9b', { digest: 'sha256-mid', parameterSize: '9B', sizeBytes: 6e9 })
const SMALL = modelInfo('m:4b')
const ROUTER_ANSWER = '{"skill":"research","role":"standard","confidence":0.9}'
const UNSURE = 'Explain the idea of opportunity cost in simple words'

const answerWith =
  (choiceId: string, seen: AskRequest[] = []): Ask =>
  (request): Promise<AskResponse> => {
    seen.push(request)
    if (request.kind !== 'question') throw new Error('unexpected approval')
    return Promise.resolve({
      kind: 'answer',
      answer: { questionId: request.question.id, choiceId, source: 'user' },
    })
  }

/** Probed profiles (native calls) for the other models, so one reply is one call. */
async function probeOthers(dataDir: string): Promise<void> {
  const store = createProfileStore(join(dataDir, 'profiles'))
  const base = { runtimeId: 'fake', probeVersion: PROBE_VERSION, tier: 'standard' } as const
  await store.write(sampleProfile({ ...base, model: 'big:27b', digest: 'sha256-big' }))
  await store.write(sampleProfile({ ...base, model: 'mid:9b', digest: 'sha256-mid' }))
}

async function run(options: TestCoreOptions, turn: Record<string, unknown>) {
  const t = await createTestCore({ models: [SMALL, BIG], ...options })
  await probeOthers(t.dataDir)
  const session = await t.core.sessions.create()
  const started = await t.core.startTurn(session.id, { text: 'hi there', ...turn })
  const events = await collect(started.events)
  await started.done
  return { t, started, events }
}

const names = (events: readonly TurnEvent[], type: TurnEvent['type']): readonly string[] =>
  events.filter((event) => event.type === type).map((event) => event.type)

const modelsCalled = (t: Awaited<ReturnType<typeof run>>['t']) =>
  t.provider.requests().map((request) => request.model)

describe('orchestrator off (the default)', () => {
  it('runs the chosen model for the whole turn, with no router call and no delegate tool', async () => {
    const { t, started } = await run({ script: [say('Hello!')] }, { text: UNSURE })
    expect(started.orchestrator).toBe(false)
    expect(t.provider.requests()).toHaveLength(1)
    const request = t.provider.requests()[0]
    expect(request?.format).toBeUndefined()
    expect((request?.tools ?? []).map((tool) => tool.name)).not.toContain('delegate')
  })

  it('routes the skill from the table, with no model, when the skill is auto', async () => {
    const { t, started } = await run({ script: [say('ok')] }, { text: 'fix the bug in main.ts' })
    expect(started.skill).toBe('code')
    expect(started.routing).toMatchObject({ role: 'coder', source: 'table' })
    expect(t.provider.requests()).toHaveLength(1)
  })

  it('does not look at which models are installed or loaded to route', async () => {
    const { started } = await run({ script: [say('ok')], models: [SMALL, BIG] }, { text: 'hi' })
    expect(started.model.name).toBe('m:4b')
  })
})

describe('orchestrator on: the router model', () => {
  it('asks the loaded small model once when the table is unsure, at its own context', async () => {
    const { t, started, events } = await run(
      { script: [say(ROUTER_ANSWER), say('Done.')], loaded: [loadedModel('m:4b', 16384)] },
      { text: UNSURE, orchestrator: true, ask: answerWith('keep') },
    )
    const [routing, turn] = t.provider.requests()
    expect(routing).toMatchObject({ model: 'm:4b', numCtx: 16384, maxTokens: 64, think: false })
    expect(routing?.format).toMatchObject({ type: 'object' })
    expect(routing?.tools).toBeUndefined()
    expect(turn?.model).toBe('m:4b')
    expect(started.routing).toMatchObject({ role: 'standard', source: 'router' })
    expect(started.skill).toBe('research')
    expect(finalOf(events).summary).toBe('Done.')
  })

  it('does not call the model when the table is sure', async () => {
    const { t } = await run(
      { script: [say('ok')] },
      { text: 'fix the bug in main.ts', orchestrator: true, ask: answerWith('keep') },
    )
    expect(t.provider.requests()).toHaveLength(1)
  })

  it('never loads a model to route: with nothing small loaded the table decides', async () => {
    const { t, started } = await run(
      { script: [say('Done.')], loaded: [loadedModel('big:27b', 32768)] },
      { text: UNSURE, orchestrator: true, model: 'big:27b' },
    )
    expect(t.provider.requests()).toHaveLength(1)
    expect(started.routing.source).toBe('table')
  })
})

describe('orchestrator on: the cold-model question', () => {
  const research = { text: 'research the latest news on solar panels', orchestrator: true }

  it('shows its estimate, and a no carries on with the loaded small model', async () => {
    const seen: AskRequest[] = []
    const { t, events } = await run(
      { script: [say('small answer')] },
      { ...research, ask: answerWith('keep', seen) },
    )
    const question = seen[0]
    expect(question?.kind === 'question' && question.question.prompt).toMatch(
      /^Use big:27b\? It isn't loaded; loading takes about \d+ s and uses about \d+\.\d GB\.$/,
    )
    expect(question?.kind === 'question' && question.question.choices?.map((c) => c.label)).toEqual(
      ['Load it', 'Use m:4b instead'],
    )
    expect(names(events, 'question')).toHaveLength(1)
    expect(names(events, 'question.answered')).toHaveLength(1)
    expect(checkTurnStream(events)).toEqual([])
    expect(modelsCalled(t)).toEqual(['m:4b'])
    expect(finalOf(events).summary).toBe('small answer')
  })

  it('runs the bigger model on a yes', async () => {
    const { t, events } = await run(
      { script: [say('big answer')] },
      { ...research, ask: answerWith('load') },
    )
    expect(modelsCalled(t)).toEqual(['big:27b'])
    expect(finalOf(events).summary).toBe('big answer')
    expect(checkTurnStream(events)).toEqual([])
  })

  it('does not ask when the chosen model is already loaded', async () => {
    const { t, events } = await run(
      {
        script: [say('big answer')],
        loaded: [loadedModel('m:4b', 16384), loadedModel('big:27b', 32768)],
      },
      research,
    )
    expect(names(events, 'question')).toHaveLength(0)
    expect(modelsCalled(t)).toEqual(['big:27b'])
  })

  it('never asks about a load that is refused: it falls back and says so', async () => {
    const seen: AskRequest[] = []
    const { t, events } = await run(
      { script: [say('small answer')], deps: { totalMemBytes: 20 * 1024 ** 3 } },
      { ...research, ask: answerWith('load', seen) },
    )
    expect(seen).toHaveLength(0)
    const note = events.find((event) => event.type === 'progress.note')
    expect(note?.type === 'progress.note' && note.text).toMatch(
      /^Not using big:27b: .*Using m:4b instead\.$/,
    )
    expect(modelsCalled(t)).toEqual(['m:4b'])
    expect(checkTurnStream(events)).toEqual([])
  })

  it('loads without asking when the user pre-approved cold loads', async () => {
    const { t, events } = await run(
      { script: [say('big answer')], config: { allowColdLoad: true } },
      research,
    )
    expect(names(events, 'question')).toHaveLength(0)
    expect(modelsCalled(t)).toEqual(['big:27b'])
  })

  it('names the model that runs after a yes, and the delegate sub-agent follows it', async () => {
    const reply = call('d1', 'delegate', { task: 'look it up' })
    const { t, events } = await run(
      { script: [reply, say('sub result'), say('done')] },
      { ...research, ask: answerWith('load') },
    )
    const notes = events.flatMap((e) => (e.type === 'progress.note' ? [e.text] : []))
    expect(notes).toContain('Using big:27b.')
    expect(modelsCalled(t)).toEqual(['big:27b', 'big:27b', 'big:27b'])
  })

  it('uses a model the user assigned to the role', async () => {
    const { t } = await run(
      {
        script: [say('ok')],
        models: [SMALL, BIG, MID],
        config: { roles: { standard: 'mid:9b' }, allowColdLoad: true },
      },
      research,
    )
    expect(modelsCalled(t)).toEqual(['mid:9b'])
  })

  it('falls back to the loaded model when the built-in small model is not installed', async () => {
    const { t, started, events } = await run(
      {
        script: [say(ROUTER_ANSWER), say('Done.')],
        models: [SMALL],
        loaded: [loadedModel('m:4b', 16384)],
        config: { roles: { small: 'qwen3.5:2b' } },
      },
      { text: UNSURE, orchestrator: true, ask: answerWith('keep') },
    )
    expect(started.model.name).toBe('m:4b')
    expect(modelsCalled(t)).not.toContain('qwen3.5:2b')
    expect(finalOf(events).ending).toBe('answered')
  })

  it('with nothing loaded and no model named, says so plainly (not a missing built-in model)', async () => {
    await expect(
      run(
        {
          script: [say('Done.')],
          models: [SMALL],
          loaded: [],
          config: { roles: { small: 'qwen3.5:2b' } },
        },
        { text: UNSURE, orchestrator: true },
      ),
    ).rejects.toMatchObject({
      code: 'model_not_found',
      message: expect.stringMatching(/No model was chosen and none is loaded/) as unknown,
    })
  })

  it('uses a named model as it is, without picking another', async () => {
    const seen: AskRequest[] = []
    const { t } = await run(
      { script: [say('ok')] },
      { ...research, model: 'm:4b', ask: answerWith('load', seen) },
    )
    expect(seen).toHaveLength(0)
    expect(modelsCalled(t)).toEqual(['m:4b'])
  })
})

describe('orchestrator on: escalation', () => {
  const bad = (id: string) => call(id, 'no_such_tool', {})

  it('suggests a larger model after repeated invalid calls, and a retry on a yes runs it once', async () => {
    const seen: AskRequest[] = []
    const { t, events } = await run(
      { script: [bad('a'), bad('b'), bad('c'), say('the big model did it')] },
      { text: 'hello there', orchestrator: true, ask: answerWith('load', seen) },
    )
    expect(modelsCalled(t)).toEqual(['m:4b', 'm:4b', 'm:4b', 'big:27b'])
    const question = seen[0]
    expect(question?.kind === 'question' && question.question.prompt).toContain(
      'm:4b struggled with this. Retry with big:27b?',
    )
    expect(question?.kind === 'question' && question.question.prompt).toContain('starts over')
    expect(names(events, 'final')).toHaveLength(1)
    expect(finalOf(events)).toMatchObject({ summary: 'the big model did it', ending: 'answered' })
    expect(checkTurnStream(events)).toEqual([])
  })

  it('keeps the first result on a no, and never retries by itself', async () => {
    const { t, events } = await run(
      { script: [bad('a'), bad('b'), bad('c')] },
      { text: 'hello there', orchestrator: true, ask: answerWith('keep') },
    )
    expect(modelsCalled(t)).toEqual(['m:4b', 'm:4b', 'm:4b'])
    expect(finalOf(events).ending).toBe('failed')
    expect(events.some((event) => event.type === 'progress.note')).toBe(true)
    expect(checkTurnStream(events)).toEqual([])
  })

  it('stays silent when the turn goes well', async () => {
    const { events } = await run(
      { script: [say('fine')] },
      { text: 'hello there', orchestrator: true, ask: answerWith('load') },
    )
    expect(names(events, 'question')).toHaveLength(0)
    expect(events.some((event) => event.type === 'progress.note')).toBe(false)
  })

  it('offers nothing when there is no larger model, only the note', async () => {
    const { events } = await run(
      { script: [bad('a'), bad('b'), bad('c')], models: [SMALL] },
      { text: 'hello there', orchestrator: true, ask: answerWith('load') },
    )
    expect(names(events, 'question')).toHaveLength(0)
    expect(events.some((event) => event.type === 'progress.note')).toBe(true)
  })
})

describe('orchestrator on: delegate', () => {
  const delegate = (task: string) => call('d1', 'delegate', { task })

  it('is offered, and a sub-agent runs a capped read-only turn without the delegate tool', async () => {
    const { t, events } = await run(
      { script: [delegate('look at the readme'), say('the readme says hi'), say('All done.')] },
      {
        text: 'summarise the readme in my folder',
        orchestrator: true,
        skill: 'code',
        model: 'm:4b',
      },
    )
    const [parent, sub, parentAgain] = t.provider.requests()
    expect(parent?.tools?.map((tool) => tool.name)).toContain('delegate')
    expect(sub?.tools?.map((tool) => tool.name)).not.toContain('delegate')
    expect(
      sub?.tools?.every((tool) => !['edit_file', 'write_file', 'run_shell'].includes(tool.name)),
    ).toBe(true)
    expect(sub?.messages.some((m) => m.content.includes('Your task: look at the readme'))).toBe(
      true,
    )
    expect(sub?.messages.some((m) => m.content.includes('summarise the readme'))).toBe(true)
    expect(parentAgain?.messages.some((m) => m.content.includes('the readme says hi'))).toBe(true)
    const types = events.map((event) => event.type)
    expect(types.indexOf('subtask.started')).toBeLessThan(types.indexOf('subtask.finished'))
    expect(events.find((event) => event.type === 'subtask.finished')).toMatchObject({
      state: 'done',
    })
    const result = events.find((event) => event.type === 'tool.result')
    expect(result).toMatchObject({ status: 'ok', untrusted: true })
    expect(finalOf(events).summary).toBe('All done.')
    expect(checkTurnStream(events)).toEqual([])
  })

  it('runs the sub-agent on a loaded model of the asked role, and never loads one for it', async () => {
    const withRole = call('d1', 'delegate', { task: 'look it up', role: 'standard' })
    const both = [loadedModel('m:4b', 16384), loadedModel('big:27b', 32768)]
    const { t } = await run(
      { script: [withRole, say('sub result'), say('done')], loaded: both },
      {
        text: 'summarise the readme in my folder',
        orchestrator: true,
        skill: 'code',
        model: 'm:4b',
      },
    )
    expect(modelsCalled(t)).toEqual(['m:4b', 'big:27b', 'm:4b'])
    const cold = call('d2', 'delegate', { task: 'look it up', role: 'large' })
    const again = await run(
      { script: [cold, say('sub result'), say('done')] },
      {
        text: 'summarise the readme in my folder',
        orchestrator: true,
        skill: 'code',
        model: 'm:4b',
      },
    )
    expect(modelsCalled(again.t)).toEqual(['m:4b', 'm:4b', 'm:4b'])
  })

  it('is not offered when the orchestrator is off', async () => {
    const { t } = await run(
      { script: [say('ok')] },
      { text: 'summarise the readme in my folder', skill: 'code' },
    )
    expect(t.provider.requests()[0]?.tools?.map((tool) => tool.name)).not.toContain('delegate')
  })

  it('a sub-agent that tries to delegate has no such tool, so the call is invalid', async () => {
    const { t, events } = await run(
      {
        script: [
          delegate('go deeper'),
          call('d2', 'delegate', { task: 'and deeper' }),
          call('d3', 'delegate', { task: 'and deeper' }),
          call('d4', 'delegate', { task: 'and deeper' }),
          say('parent ends'),
        ],
      },
      {
        text: 'summarise the readme in my folder',
        orchestrator: true,
        skill: 'code',
        model: 'm:4b',
      },
    )
    expect(t.provider.requests()[1]?.tools?.map((tool) => tool.name)).not.toContain('delegate')
    expect(events.find((event) => event.type === 'subtask.finished')).toMatchObject({
      state: 'failed',
    })
    expect(finalOf(events).summary).toBe('parent ends')
  })
})
