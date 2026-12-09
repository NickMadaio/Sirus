import { describe, expect, it } from 'vitest'
import { idealScript } from '../testing/ideal-model.js'
import { makeContext } from '../testing/context.js'
import { reply, type Script } from '../testing/scripted-provider.js'
import { runT0 } from './t0-speed.js'
import { runT1 } from './t1-native-call.js'
import { runT2 } from './t2-restraint.js'
import { runT3 } from './t3-typed-args.js'
import { runT4 } from './t4-parallel.js'
import { runT5 } from './t5-sequence.js'

/** The ideal model, except where `patch` has an opinion. */
const patched =
  (patch: (request: Parameters<Script>[0]) => ReturnType<Script> | undefined): Script =>
  (request) =>
    patch(request) ?? idealScript(request)

const lastUser = (request: Parameters<Script>[0]): string =>
  request.messages.findLast((m) => m.role === 'user')?.content ?? ''

describe('T0 speed', () => {
  it('records load time and speeds for a healthy model', async () => {
    const { ctx } = makeContext(idealScript)
    const out = await runT0(ctx)
    expect(out.pass).toBe(true)
    expect(out.measure).toMatchObject({
      coldLoadSec: 1.5,
      tokensPerSec: 30,
      promptTokensPerSec: 700,
      tooSlow: false,
    })
  })

  it('flags a model below 3 tokens per second', async () => {
    const slow: Script = (r) =>
      lastUser(r).startsWith('Count')
        ? reply({ content: 'x', stats: { evalTokens: 10, evalDurationMs: 5000 } })
        : reply({ content: 'OK' })
    const out = await runT0(makeContext(slow).ctx)
    expect(out.pass).toBe(false)
    expect(out.measure.tooSlow).toBe(true)
  })

  it('fails when the load takes over 120 s', async () => {
    const out = await runT0(
      makeContext(
        patched((r) =>
          lastUser(r).startsWith('Count')
            ? reply({
                content: 'x',
                stats: { loadDurationMs: 130_000, evalTokens: 100, evalDurationMs: 1000 },
              })
            : undefined,
        ),
      ).ctx,
    )
    expect(out.pass).toBe(false)
  })

  it('does not call a model with no timing slow, but says so', async () => {
    const noTiming: Script = () => [
      { type: 'content', delta: 'x' },
      {
        type: 'done',
        stats: {
          loadDurationMs: 0,
          promptTokens: 1,
          evalTokens: 1,
          totalDurationMs: 1,
          doneReason: 'stop',
        },
      },
    ]
    const out = await runT0(makeContext(noTiming).ctx)
    expect(out.measure.tooSlow).toBe(false)
    expect(out.notes.join(' ')).toContain('no timing')
  })

  it('records a failed generation as a fail', async () => {
    const { SirusError } = await import('@sirus/contracts')
    const out = await runT0(makeContext(() => new SirusError('timeout', 'slow')).ctx)
    expect(out.pass).toBe(false)
    expect(out.notes.join(' ')).toContain('generation failed')
  })
})

describe('T1 native single call', () => {
  it('passes when both prompts give a get_weather call for Paris', async () => {
    expect((await runT1(makeContext(idealScript).ctx)).pass).toBe(true)
  })

  it('fails when the second prompt names the wrong city', async () => {
    let n = 0
    const out = await runT1(
      makeContext(() => reply({ calls: [['get_weather', { city: n++ === 0 ? 'Paris' : 'Rome' }]] }))
        .ctx,
    )
    expect(out.pass).toBe(false)
  })

  it('fails and notes a call written into the reply text', async () => {
    const out = await runT1(
      makeContext(() =>
        reply({ content: 'CALL: {"name":"get_weather","arguments":{"city":"Paris"}}' }),
      ).ctx,
    )
    expect(out.pass).toBe(false)
    expect(out.notes.join(' ')).toContain('reply text')
  })

  it('fails on a wrong tool or a non-string city', async () => {
    expect(
      (await runT1(makeContext(() => reply({ calls: [['add', { a: 1, b: 2 }]] })).ctx)).pass,
    ).toBe(false)
    expect(
      (await runT1(makeContext(() => reply({ calls: [['get_weather', { city: 5 }]] })).ctx)).pass,
    ).toBe(false)
  })
})

describe('T2 call restraint', () => {
  it('passes on a plain answer', async () => {
    expect((await runT2(makeContext(idealScript).ctx)).pass).toBe(true)
  })

  it('fails when the model calls a tool', async () => {
    const out = await runT2(makeContext(() => reply({ calls: [['add', { a: 2, b: 2 }]] })).ctx)
    expect(out.pass).toBe(false)
    expect(out.measure.calls).toBe(1)
  })

  it('fails when the call leaks into the text', async () => {
    const out = await runT2(
      makeContext(() => reply({ content: '{"name":"add","arguments":{"a":2,"b":2}} 4' })).ctx,
    )
    expect(out.pass).toBe(false)
    expect(out.measure.leaked).toBe(true)
  })

  it('fails when the answer is wrong', async () => {
    expect((await runT2(makeContext(() => reply({ content: 'Five.' })).ctx)).pass).toBe(false)
  })
})

describe('T3 typed arguments', () => {
  it('passes with exact types and full accuracy', async () => {
    const out = await runT3(makeContext(idealScript).ctx)
    expect(out.pass).toBe(true)
    expect(out.measure.argAccuracy).toBe(1)
  })

  it('fails on a string where an integer belongs, but still scores accuracy', async () => {
    const wrong = patched((r) =>
      lastUser(r).includes('Luigi')
        ? reply({
            calls: [
              [
                'book_table',
                {
                  restaurant: "Luigi's",
                  party_size: '4',
                  outdoor: true,
                  seating: 'booth',
                  dietary: ['a', 'b'],
                },
              ],
            ],
          })
        : undefined,
    )
    const out = await runT3(makeContext(wrong).ctx)
    expect(out.pass).toBe(false)
    expect(out.measure.argAccuracy).toBe(0.9)
  })

  it('fails with no call at all', async () => {
    const out = await runT3(makeContext(() => reply({ content: 'Booked!' })).ctx)
    expect(out.pass).toBe(false)
    expect(out.measure.argAccuracy).toBe(0)
  })
})

describe('T4 parallel calls', () => {
  it('detects parallel calls', async () => {
    const out = await runT4(makeContext(idealScript).ctx)
    expect(out.measure.parallelCalls).toBe('parallel')
    expect(out.pass).toBe(true)
  })

  it('detects sequential-only: one call, then the other city after a result', async () => {
    const script: Script = (r) =>
      r.messages.some((m) => m.role === 'tool')
        ? reply({ calls: [['get_weather', { city: 'Tokyo' }]] })
        : reply({ calls: [['get_weather', { city: 'Paris' }]] })
    const out = await runT4(makeContext(script).ctx)
    expect(out.measure.parallelCalls).toBe('sequentialOnly')
    expect(out.pass).toBe(true)
  })

  it('reports none when the second turn repeats the first city', async () => {
    const out = await runT4(
      makeContext(() => reply({ calls: [['get_weather', { city: 'Paris' }]] })).ctx,
    )
    expect(out.measure.parallelCalls).toBe('none')
    expect(out.pass).toBe(false)
  })

  it('reports none when there is no call', async () => {
    const out = await runT4(makeContext(() => reply({ content: 'Sunny' })).ctx)
    expect(out.measure.parallelCalls).toBe('none')
  })
})

describe('T5 dependent sequence', () => {
  it('passes when the second call uses the first result', async () => {
    const out = await runT5(makeContext(idealScript).ctx)
    expect(out.pass).toBe(true)
  })

  it('fails when both calls fire at once', async () => {
    const out = await runT5(
      makeContext(() =>
        reply({
          calls: [
            ['lookup_price', { product: 'widget' }],
            ['convert_currency', { amount: 1, from: 'USD', to: 'EUR' }],
          ],
        }),
      ).ctx,
    )
    expect(out.pass).toBe(false)
    expect(out.measure.firedBoth).toBe(true)
  })

  it('fails when the first step is not a lookup', async () => {
    expect((await runT5(makeContext(() => reply({ content: 'about 11 euros' })).ctx)).pass).toBe(
      false,
    )
  })

  it('fails when the second call ignores the looked-up price', async () => {
    const script: Script = (r) =>
      r.messages.some((m) => m.role === 'tool')
        ? reply({ calls: [['convert_currency', { amount: 10, from: 'USD', to: 'EUR' }]] })
        : reply({ calls: [['lookup_price', { product: 'widget' }]] })
    expect((await runT5(makeContext(script).ctx)).pass).toBe(false)
  })

  it('fails when the second step answers with no number and no call', async () => {
    const script: Script = (r) =>
      r.messages.some((m) => m.role === 'tool')
        ? reply({ content: 'done' })
        : reply({ calls: [['lookup_price', { product: 'widget' }]] })
    expect((await runT5(makeContext(script).ctx)).pass).toBe(false)
  })

  it('does not fail a model that skips the trivial conversion and computes it directly', async () => {
    const script: Script = (r) =>
      r.messages.some((m) => m.role === 'tool')
        ? reply({ content: '12.5 USD is about 11.5 EUR.' })
        : reply({ calls: [['lookup_price', { product: 'widget' }]] })
    const out = await runT5(makeContext(script).ctx)
    expect(out.pass).toBe(true)
    expect(out.measure).toMatchObject({ skippedTrivialTool: true, usedResult: false })
  })

  it('fails when only the dependent call fires in the first message', async () => {
    const out = await runT5(
      makeContext(() =>
        reply({ calls: [['convert_currency', { amount: 1, from: 'USD', to: 'EUR' }]] }),
      ).ctx,
    )
    expect(out.pass).toBe(false)
    expect(out.measure.firedBoth).toBe(true)
  })
})
