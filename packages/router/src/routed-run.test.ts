import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  SirusError,
  createToolRegistry,
  defineTool,
  toolOk,
  type TurnEventPayload,
  checkTurnStream,
  createEventSequencer,
  type RunTurn,
  type TurnEvent,
} from '@sirus/contracts'
import { coldQuestion, retryQuestion } from './cold-model.js'
import { createSubtaskBus } from './delegate.js'
import { runRouted, type Attempt, type Offer, type RoutedPlan } from './routed-run.js'
import {
  choose,
  ending,
  scriptedRun,
  stepPayloads,
  turnDeps,
  turnInput,
  type AnswerScript,
} from './testing.js'

const PLAN = {
  action: 'ask_user',
  reason: 'large_cold_load',
  message: 'm',
  numCtx: 8192,
  wouldEvict: [],
  estimateMs: 12_000,
} as const

const attemptOf = (model: string, script?: AnswerScript, signal?: AbortSignal): Attempt => ({
  input: turnInput({ model: { provider: 'fake', name: model } }),
  deps: turnDeps(script, signal).deps,
})

const types = (events: readonly TurnEvent[]): readonly string[] => events.map((e) => e.type)
const modelsRun = (calls: readonly { readonly model: { readonly name: string } }[]) =>
  calls.map((c) => c.model.name)

async function collect(stream: AsyncIterable<TurnEvent>): Promise<readonly TurnEvent[]> {
  const seen: TurnEvent[] = []
  for await (const event of stream) seen.push(event)
  return seen
}

function plan(patch: Partial<RoutedPlan> & { readonly first: Attempt }): RoutedPlan {
  return { stepCap: 25, bus: createSubtaskBus(), ...patch }
}

const offerTo = (name: string, question: 'cold' | 'retry', attempt?: Attempt): Offer => {
  const input = {
    model: name,
    plan: PLAN,
    usesBytes: 18e9,
    fallback: 'small:4b',
    questionId: 'question_9',
  }
  return {
    question:
      question === 'cold'
        ? coldQuestion(input)
        : retryQuestion({ model: name, fallback: 'small:4b', questionId: 'question_9' }),
    accept: () => Promise.resolve(attempt ?? attemptOf(name)),
  }
}

describe('runRouted without anything to ask', () => {
  it('passes the loop events through as one valid stream', async () => {
    const { run, calls } = scriptedRun([[...stepPayloads(1), ...ending('answered')]])
    const events = await collect(runRouted(plan({ first: attemptOf('small:4b') }), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(types(events)).toEqual([
      'turn.started', 'turn.state', 'step.started', 'step.finished', 'final', 'turn.state',
    ]) // prettier-ignore
    expect(modelsRun(calls())).toEqual(['small:4b'])
  })
})

describe('the cold-model question', () => {
  const coldPlan = (script: AnswerScript, extra: Partial<RoutedPlan> = {}) => {
    const first = attemptOf('small:4b', script)
    return plan({ first, cold: offerTo('big:27b', 'cold'), ...extra })
  }

  it('shows the estimate, and a no carries on with the loaded model', async () => {
    const { run, calls } = scriptedRun([ending('answered', 'done on small')])
    const events = await collect(runRouted(coldPlan(choose('keep')), run))
    expect(checkTurnStream(events)).toEqual([])
    const question = events.find((e) => e.type === 'question')
    expect(question?.type === 'question' && question.question.prompt).toBe(
      "Use big:27b? It isn't loaded; loading takes about 12 s and uses about 18.0 GB.",
    )
    expect(types(events).slice(0, 7)).toEqual([
      'turn.started', 'turn.state', 'question', 'turn.state', 'question.answered', 'turn.state', 'final',
    ]) // prettier-ignore
    expect(events[3]).toMatchObject({ type: 'turn.state', state: 'waiting_input' })
    expect(modelsRun(calls())).toEqual(['small:4b'])
  })

  it('runs the big model on a yes', async () => {
    const { run, calls } = scriptedRun([ending('answered')])
    const events = await collect(runRouted(coldPlan(choose('load')), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(modelsRun(calls())).toEqual(['big:27b'])
  })

  it('names the model that runs after a yes, in the note and as the turn model', async () => {
    const { run } = scriptedRun([ending('answered')])
    const events = await collect(runRouted(coldPlan(choose('load')), run))
    const using = events.find((e) => e.type === 'progress.note' && e.text === 'Using big:27b.')
    expect(using).toMatchObject({ model: { name: 'big:27b' } })
  })

  it('treats an answer by "pick for me", or a broken answer, as a no', async () => {
    const picked: AnswerScript = (request) => ({
      kind: 'answer',
      answer: {
        questionId: request.kind === 'question' ? request.question.id : '',
        pickedForMe: true,
        source: 'user',
      },
    })
    const broken: AnswerScript = () => {
      throw new Error('bad surface')
    }
    for (const script of [picked, broken]) {
      const { run, calls } = scriptedRun([ending('answered')])
      const events = await collect(runRouted(coldPlan(script), run))
      expect(checkTurnStream(events)).toEqual([])
      expect(modelsRun(calls())).toEqual(['small:4b'])
    }
  })

  it('continues with the loaded model when the yes cannot be set up', async () => {
    const { run, calls } = scriptedRun([ending('answered')])
    const first = attemptOf('small:4b', choose('load'))
    const cold = { ...offerTo('big:27b', 'cold'), accept: () => Promise.resolve(undefined) }
    await collect(runRouted(plan({ first, cold }), run))
    expect(modelsRun(calls())).toEqual(['small:4b'])
  })

  it('says why the yes could not be set up, and passes the turn signal to the offer', async () => {
    const { run, calls } = scriptedRun([ending('answered')])
    const controller = new AbortController()
    const first = attemptOf('small:4b', choose('load'), controller.signal)
    const seen: (AbortSignal | undefined)[] = []
    const cold = {
      ...offerTo('big:27b', 'cold'),
      accept: (signal?: AbortSignal) => {
        seen.push(signal)
        return Promise.reject(new Error("Couldn't load big:27b: needs ~18 GB, only 4 GB free now"))
      },
    }
    const events = await collect(runRouted(plan({ first, cold }), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(seen).toEqual([controller.signal])
    expect(modelsRun(calls())).toEqual(['small:4b'])
    expect(
      events.some((e) => e.type === 'progress.note' && e.text.includes('only 4 GB free now')),
    ).toBe(true)
  })

  it('ends as cancelled when the user cancels while the question is open', async () => {
    const controller = new AbortController()
    const cancelAsk: AnswerScript = () => {
      controller.abort()
      throw new SirusError('cancelled', 'Cancelled')
    }
    const { run, calls } = scriptedRun([ending('answered')])
    const first = attemptOf('small:4b', cancelAsk, controller.signal)
    const events = await collect(runRouted(plan({ first, cold: offerTo('big:27b', 'cold') }), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(events.find((e) => e.type === 'final')).toMatchObject({
      result: { ending: 'cancelled' },
    })
    expect(calls()).toHaveLength(0)
  })

  it('says why a model was not used, before the run, when nothing is asked', async () => {
    const { run } = scriptedRun([ending('answered')])
    const first = attemptOf('small:4b')
    const events = await collect(
      runRouted(plan({ first, notes: ['Not using big:27b: too big.'] }), run),
    )
    expect(checkTurnStream(events)).toEqual([])
    expect(events[2]).toMatchObject({ type: 'progress.note', text: 'Not using big:27b: too big.' })
  })

  it('opens with the routing line, marked as such, before the other notes', async () => {
    const { run } = scriptedRun([ending('answered')])
    const first = attemptOf('small:4b')
    const routeNote = 'Routed by tev1:0.8b → chat on small:4b (82%)'
    const events = await collect(
      runRouted(plan({ first, routeNote, notes: ['Another note.'] }), run),
    )
    expect(checkTurnStream(events)).toEqual([])
    expect(events[2]).toMatchObject({ type: 'progress.note', text: routeNote, routing: true })
    expect(events[3]).toMatchObject({ type: 'progress.note', text: 'Another note.' })
  })

  it('carries the structured route on the routing line, for the chip', async () => {
    const { run } = scriptedRun([ending('answered')])
    const route = { by: 'rules', skill: 'chat', model: 'small:4b', reason: 'warming up' } as const
    const events = await collect(
      runRouted(plan({ first: attemptOf('small:4b'), routeNote: 'Rules picked chat', route }), run),
    )
    expect(events[2]).toMatchObject({ type: 'progress.note', routing: true, route })
  })
})

describe('escalation', () => {
  const struggling = () => [...stepPayloads(1), ...ending('loop_detected', 'Stopped: same call.')]

  it('stays out of the way when the turn went fine', async () => {
    const { run } = scriptedRun([ending('answered')])
    let offered = 0
    const escalate = () => {
      offered += 1
      return Promise.resolve(undefined)
    }
    const events = await collect(runRouted(plan({ first: attemptOf('small:4b'), escalate }), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(offered).toBe(0)
    expect(types(events)).not.toContain('progress.note')
  })

  it('suggests a larger model after a loop-guard stop, and a no keeps the first result', async () => {
    const { run, calls } = scriptedRun([struggling()])
    const first = attemptOf('small:4b', choose('keep'))
    const escalate = () => Promise.resolve(offerTo('big:27b', 'retry'))
    const events = await collect(runRouted(plan({ first, escalate }), run))
    expect(checkTurnStream(events)).toEqual([])
    const noteEvent = events.find((e) => e.type === 'progress.note')
    expect(noteEvent?.type === 'progress.note' && noteEvent.text).toContain('small:4b struggled')
    expect(types(events)).toContain('question')
    expect(events.find((e) => e.type === 'final')).toMatchObject({
      result: { ending: 'loop_detected' },
    })
    expect(modelsRun(calls())).toEqual(['small:4b'])
  })

  it('retries once with the larger model on a yes, as one stream with one final', async () => {
    const { run, calls } = scriptedRun([
      struggling(),
      [...stepPayloads(1), ...ending('answered', 'big did it')],
    ])
    const first = attemptOf('small:4b', choose('load'))
    const escalate = () => Promise.resolve(offerTo('big:27b', 'retry'))
    const events = await collect(runRouted(plan({ first, escalate }), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(modelsRun(calls())).toEqual(['small:4b', 'big:27b'])
    const finals = events.filter((e) => e.type === 'final')
    expect(finals).toHaveLength(1)
    expect(finals[0]).toMatchObject({ result: { summary: 'big did it', ending: 'answered' } })
    expect(
      events.some((e) => e.type === 'progress.note' && e.text === 'Retrying with big:27b.'),
    ).toBe(true)
  })

  it('does not retry a second time even if the retry also struggles', async () => {
    const { run, calls } = scriptedRun([struggling(), struggling()])
    const first = attemptOf('small:4b', choose('load'))
    const escalate = () => Promise.resolve(offerTo('big:27b', 'retry'))
    const events = await collect(runRouted(plan({ first, escalate }), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(calls()).toHaveLength(2)
  })

  it('only suggests, with no question, when no larger model is available', async () => {
    const { run } = scriptedRun([struggling()])
    const escalate = () => Promise.resolve(undefined)
    const events = await collect(runRouted(plan({ first: attemptOf('small:4b'), escalate }), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(types(events)).toContain('progress.note')
    expect(types(events)).not.toContain('question')
  })

  it('does not suggest anything for a cancelled turn', async () => {
    const controller = new AbortController()
    controller.abort()
    const { run } = scriptedRun([ending('cancelled')])
    const first = attemptOf('small:4b', choose('load'), controller.signal)
    const escalate = () => Promise.resolve(offerTo('big:27b', 'retry'))
    const events = await collect(runRouted(plan({ first, escalate }), run))
    expect(types(events)).not.toContain('question')
  })

  it('keeps the finished answer when the user cancels the retry question', async () => {
    const controller = new AbortController()
    const cancelAsk: AnswerScript = () => {
      controller.abort()
      throw new SirusError('cancelled', 'Cancelled')
    }
    const { run } = scriptedRun([struggling()])
    const first = attemptOf('small:4b', cancelAsk, controller.signal)
    const escalate = () => Promise.resolve(offerTo('big:27b', 'retry'))
    const events = await collect(runRouted(plan({ first, escalate }), run))
    expect(checkTurnStream(events)).toEqual([])
    expect(events.filter((e) => e.type === 'final')).toHaveLength(1)
    expect(events.find((e) => e.type === 'final')).toMatchObject({
      result: { ending: 'loop_detected', summary: 'Stopped: same call.' },
    })
    expect(events.at(-1)).toMatchObject({ type: 'turn.state', state: 'failed' })
  })

  it('tells the retry offer how many side-effecting calls the first attempt made', async () => {
    const tool = (name: string, sideEffects: 'none' | 'local') =>
      defineTool({
        name,
        description: name,
        inputSchema: z.object({}),
        tier: 'auto',
        sideEffects,
        run: () => Promise.resolve(toolOk('ok')),
      })
    const call = (id: string, name: string): readonly TurnEventPayload[] => [
      { type: 'tool.call', callId: id, name, label: name, args: {} },
      {
        type: 'tool.result',
        callId: id,
        status: 'ok',
        summary: 'ok',
        untrusted: false,
        durationMs: 1,
      },
    ]
    const { run } = scriptedRun([
      [
        ...call('c1', 'write_file'),
        ...call('c2', 'read_file'),
        ...call('c3', 'write_file'),
        ...ending('loop_detected'),
      ],
    ])
    const base = attemptOf('small:4b', choose('keep'))
    const tools = createToolRegistry([tool('write_file', 'local'), tool('read_file', 'none')])
    const first = { ...base, deps: { ...base.deps, tools } }
    let seen: unknown
    const escalate: RoutedPlan['escalate'] = (_verdict, _attempt, context) => {
      seen = context
      return Promise.resolve(undefined)
    }
    await collect(runRouted(plan({ first, escalate }), run))
    expect(seen).toEqual({ sideEffectCalls: 2 })
  })

  it('sums the stats of both runs after a retry', async () => {
    const withStats = (steps: number, kind: 'loop_detected' | 'answered') =>
      ending(kind).map((p) =>
        p.type === 'final'
          ? { ...p, result: { ...p.result, stats: { ...p.result.stats, steps, toolCalls: steps } } }
          : p,
      )
    const { run } = scriptedRun([withStats(3, 'loop_detected'), withStats(2, 'answered')])
    const first = attemptOf('small:4b', choose('load'))
    const escalate = () => Promise.resolve(offerTo('big:27b', 'retry'))
    const events = await collect(runRouted(plan({ first, escalate }), run))
    expect(events.find((e) => e.type === 'final')).toMatchObject({
      result: { stats: { steps: 5, toolCalls: 5 } },
    })
  })
})

describe('subtask events from delegate', () => {
  it('appear in order, before the tool result that reports them', async () => {
    const bus = createSubtaskBus()
    const run: RunTurn = async function* (input, deps) {
      const stamp = createEventSequencer({ turnId: input.turnId, clock: deps.clock })
      yield stamp({ type: 'turn.started', mode: 'work', model: input.model, text: input.text })
      yield stamp({ type: 'turn.state', state: 'working' })
      yield stamp({
        type: 'tool.call',
        callId: 'c1',
        name: 'delegate',
        label: 'Delegate',
        args: {},
      })
      await Promise.resolve()
      bus.push({ type: 'subtask.started', subtaskId: 's1', title: 't', model: input.model })
      bus.push({ type: 'subtask.finished', subtaskId: 's1', state: 'done', summary: 'ok' })
      yield stamp({
        type: 'tool.result', callId: 'c1', status: 'ok', summary: 'ok', untrusted: true, durationMs: 1,
      }) // prettier-ignore
      for (const payload of ending('answered')) yield stamp(payload)
    }
    const events = await collect(runRouted({ first: attemptOf('small:4b'), stepCap: 25, bus }, run))
    expect(checkTurnStream(events)).toEqual([])
    expect(types(events).slice(2, 6)).toEqual([
      'tool.call',
      'subtask.started',
      'subtask.finished',
      'tool.result',
    ])
  })
})
