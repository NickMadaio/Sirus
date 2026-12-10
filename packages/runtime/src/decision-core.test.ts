import { describe, expect, it } from 'vitest'
import { details, loadedModel, modelInfo } from './testing/models.js'
import { collect, createTestCore, say, scriptedProvider } from './testing/harness.js'

/** A choice and its probability for the skill and model questions. */
type Answers = Record<'skill' | 'model', [string, number]>

function decisionFetch(answers: Answers | 'fail') {
  const calls: string[] = []
  const fetch = (url: string, init?: RequestInit): Promise<Response> => {
    calls.push(url)
    if (answers === 'fail') return Promise.resolve(new Response('{}', { status: 500 }))
    const request = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      questions: Record<string, { criteria: Record<string, unknown> }>
    }
    const out: Record<string, unknown> = {}
    for (const [name, [choice, confidence]] of Object.entries<[string, number]>(answers)) {
      const options = Object.keys(request.questions[name]?.criteria ?? {})
      out[name] = {
        type: 'choice',
        choice,
        // The chosen option gets this probability; the rest share what is left.
        probabilities: Object.fromEntries(
          options.map((o) => [
            o,
            o === choice ? confidence : (1 - confidence) / (options.length - 1),
          ]),
        ),
        confidence: 0.99,
      }
    }
    return Promise.resolve(
      new Response(JSON.stringify({ model: 'tev1:0.8b', answers: out }), { status: 200 }),
    )
  }
  return { fetch, calls }
}

const models = [modelInfo('m:4b'), modelInfo('big:9b'), modelInfo('tev1:0.8b')]
const loaded = [loadedModel('m:4b', 16384), loadedModel('big:9b', 16384)]
/** The decision model in memory, as a warm-up leaves it. */
const warm = loadedModel('tev1:0.8b', 4096)

async function turnWith(
  answers: Answers | 'fail',
  extra: Record<string, unknown> = {},
  resident: typeof loaded = [...loaded, warm],
) {
  const { fetch, calls } = decisionFetch(answers)
  const inner = scriptedProvider({ script: [say('ok'), say('ok')], models, loaded: resident })
  const t = await createTestCore({
    script: [],
    deps: { provider: inner, fetch },
    config: { decision: { model: 'tev1:0.8b', warm: false } },
  })
  const session = await t.core.sessions.create()
  const turn = await t.core.startTurn(session.id, { text: 'look up usb hubs', ...extra })
  const events = await collect(turn.events)
  return { turn, events, calls, inner }
}

const routeLine = (events: Awaited<ReturnType<typeof turnWith>>['events']) =>
  events.find((e) => e.type === 'progress.note' && e.routing === true)
const noteOf = (events: Awaited<ReturnType<typeof turnWith>>['events']): string | undefined => {
  const line = routeLine(events)
  return line?.type === 'progress.note' ? line.text : undefined
}

describe('orchestrator with a decision model', () => {
  it('routes by the decision model, says so, and never chats with the decision model', async () => {
    const { turn, events, calls, inner } = await turnWith(
      { skill: ['research', 0.9], model: ['standard', 0.9] },
      { orchestrator: true },
    )
    expect(turn.routing.source).toBe('decision')
    expect(turn.skill).toBe('research')
    expect(calls[0]).toBe('http://127.0.0.1:11434/v1/systemone')
    const line = routeLine(events)
    expect(line?.type === 'progress.note' && line.text).toMatch(
      /^Routed by tev1:0.8b → research on .+ \(\d+%\)$/,
    )
    expect(inner.requests().every((request) => request.model !== 'tev1:0.8b')).toBe(true)
  })

  it('falls back to the rules when the answers are unsure', async () => {
    const { turn, events } = await turnWith(
      { skill: ['research', 0.2], model: ['standard', 0.2] },
      { orchestrator: true },
    )
    expect(turn.routing.source).toBe('table')
    expect(noteOf(events)).toMatch(/^Rules picked \w+ \(orchestrator: not sure\)$/)
  })

  it('falls back to the rules when the decision call fails, and says why', async () => {
    const { turn, events } = await turnWith('fail', { orchestrator: true })
    expect(turn.routing.source).toBe('table')
    expect(noteOf(events)).toMatch(/^Rules picked \w+ \(orchestrator: failed\)$/)
  })

  it('does not wait on a cold decision model: the rules decide and the note says warming up', async () => {
    const { turn, events, calls } = await turnWith(
      { skill: ['research', 0.9], model: ['standard', 0.9] },
      { orchestrator: true },
      loaded,
    )
    expect(calls).toEqual([])
    expect(turn.routing.source).toBe('table')
    expect(noteOf(events)).toMatch(/\(orchestrator: warming up\)$/)
  })

  it('keeps the current model when told to stay', async () => {
    const { turn } = await turnWith(
      { skill: ['chat', 0.9], model: ['stay', 0.9] },
      { orchestrator: true },
    )
    expect(turn.model.name).toBe('m:4b')
    expect(turn.routing.source).toBe('decision')
  })

  it('is not asked when orchestrator mode is off', async () => {
    const { calls, turn } = await turnWith(
      { skill: ['research', 0.9], model: ['standard', 0.9] },
      { orchestrator: false },
    )
    expect(calls).toEqual([])
    expect(turn.orchestrator).toBe(false)
  })

  it('is on by default when the decision model is installed, and off when it is not', async () => {
    const on = await turnWith({ skill: ['chat', 0.9], model: ['small', 0.9] })
    expect(on.turn.orchestrator).toBe(true)
    const inner = scriptedProvider({ script: [say('ok')], models: [modelInfo('m:4b')] })
    const t = await createTestCore({
      script: [],
      deps: { provider: { ...inner, showModel: (name) => Promise.resolve(details(name)) } },
      config: { decision: { model: 'tev1:0.8b', warm: false } },
    })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hello' })
    await collect(turn.events)
    expect(turn.orchestrator).toBe(false)
  })
})
