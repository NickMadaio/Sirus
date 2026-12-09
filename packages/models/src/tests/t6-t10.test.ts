import { SirusError } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { makeContext } from '../testing/context.js'
import { idealScript } from '../testing/ideal-model.js'
import { reply, type Script } from '../testing/scripted-provider.js'
import { runT10, skippedT10 } from './t10-vision.js'
import { runT6 } from './t6-json.js'
import { runT7, TEXT_MODE_MIN_PASSES } from './t7-text.js'
import { classifyThinking, runT8 } from './t8-thinking.js'
import { contextTargets, runT9 } from './t9-context.js'

const lastUser = (request: Parameters<Script>[0]): string =>
  request.messages.findLast((m) => m.role === 'user')?.content ?? ''

describe('T6 schema-constrained JSON', () => {
  it('passes 5 of 5, with and without thinking', async () => {
    const out = await runT6(makeContext(idealScript).ctx)
    expect(out.pass).toBe(true)
    expect(out.measure).toMatchObject({
      jsonReliability: 1,
      jsonWithThinkOk: true,
      schemaStyle: 'anyOf',
    })
  })

  it('records a partial score and fails below 5 of 5', async () => {
    const script: Script = (r) =>
      lastUser(r).includes('17 plus 25') ? reply({ content: '{"final":"42"}' }) : idealScript(r)
    const out = await runT6(makeContext(script).ctx)
    expect(out.pass).toBe(false)
    expect(out.measure.jsonReliability).toBe(0.8)
  })

  it('falls back to a flat schema when anyOf is rejected every time', async () => {
    const script: Script = (r) => {
      const format = r.format
      return typeof format === 'object' && 'anyOf' in format
        ? new SirusError('validation', 'bad schema')
        : idealScript(r)
    }
    const { ctx, provider } = makeContext(script)
    const out = await runT6(ctx)
    expect(out.measure.schemaStyle).toBe('flat')
    expect(out.pass).toBe(true)
    expect(out.notes.join(' ')).toContain('flat schema')
    expect(provider.requests.every((r) => r.tools === undefined)).toBe(true)
  })

  it('notes that thinking breaks the JSON when only the default-think round fails', async () => {
    const script: Script = (r) =>
      r.think === undefined ? reply({ content: 'not json' }) : idealScript(r)
    const out = await runT6(makeContext(script).ctx)
    expect(out.pass).toBe(true)
    expect(out.measure.jsonWithThinkOk).toBe(false)
  })

  it('rejects arrays, bad args and non-JSON', async () => {
    for (const content of [
      '[1]',
      '{"tool":"add","args":{"a":"x","b":2}}',
      '{"tool":"add","args":5}',
      '{"tool":"launch","args":{}}',
    ]) {
      const out = await runT6(
        makeContext((r) =>
          lastUser(r).includes('17 plus 25') ? reply({ content }) : idealScript(r),
        ).ctx,
      )
      expect(out.pass).toBe(false)
    }
  })

  it('accepts {"tool":"final"} as a plain answer', async () => {
    const script: Script = (r) =>
      lastUser(r).includes('hello') ? reply({ content: '{"tool":"final"}' }) : idealScript(r)
    expect((await runT6(makeContext(script).ctx)).pass).toBe(true)
  })
})

describe('T7 text protocol', () => {
  it('passes 5 of 5', async () => {
    const out = await runT7(makeContext(idealScript).ctx)
    expect(out.pass).toBe(true)
    expect(out.measure).toMatchObject({ textModePassed: 5, textModeStrict: 5 })
  })

  it('passes at the 4-of-5 threshold and counts only strict lines as strict', async () => {
    const script: Script = (r) => {
      const prompt = lastUser(r)
      if (prompt.includes('gizmo')) return reply({ content: 'I cannot.' })
      if (prompt.includes('Oslo'))
        return reply({ content: 'Sure: {"name":"get_weather","arguments":{"city":"Oslo"}}' })
      return idealScript(r)
    }
    const out = await runT7(makeContext(script).ctx)
    expect(TEXT_MODE_MIN_PASSES).toBe(4)
    expect(out.pass).toBe(true)
    expect(out.measure).toMatchObject({ textModePassed: 4, textModeStrict: 3 })
  })

  it('fails at 3 of 5', async () => {
    const script: Script = (r) =>
      /Oslo|gizmo/.test(lastUser(r)) ? reply({ content: 'no' }) : idealScript(r)
    expect((await runT7(makeContext(script).ctx)).pass).toBe(false)
  })
})

describe('T8 thinking control', () => {
  it('finds optional thinking and the call still comes out', async () => {
    const out = await runT8(makeContext(idealScript).ctx)
    expect(out.pass).toBe(true)
    expect(out.measure).toMatchObject({
      thinking: 'optional',
      thinkOverheadTokens: 295,
      callWithThinkOk: true,
      thinkLevels: [],
    })
  })

  it('finds a model with no thinking at all, even if the runtime rejects think:true', async () => {
    const script: Script = (r) =>
      r.think === true ? new SirusError('validation', 'no thinking') : reply({ content: '391' })
    const out = await runT8(makeContext(script).ctx)
    expect(out.measure.thinking).toBe('none')
  })

  it('fails when thinking cannot be turned off, and finds levels', async () => {
    const script: Script = (r) => {
      const level = r.think
      const thinking = level === 'high' ? 'a very long chain of thought' : 'short'
      return reply({
        thinking,
        content: '391',
        calls: r.tools ? [['get_weather', { city: 'Paris' }]] : [],
      })
    }
    const out = await runT8(makeContext(script).ctx)
    expect(out.measure).toMatchObject({
      thinking: 'forced',
      thinkLevels: ['low', 'medium', 'high'],
    })
    expect(out.pass).toBe(false)
  })

  it('reports no levels when the runtime refuses them', async () => {
    const script: Script = (r) =>
      typeof r.think === 'string'
        ? new SirusError('validation', 'no levels')
        : reply({ thinking: 'x', content: '391' })
    const out = await runT8(makeContext(script).ctx)
    expect(out.measure.thinkLevels).toEqual([])
  })

  it('fails when thinking on swallows the tool call', async () => {
    const script: Script = (r) => (r.tools ? reply({ content: 'It is sunny.' }) : idealScript(r))
    const out = await runT8(makeContext(script).ctx)
    expect(out.pass).toBe(false)
    expect(out.measure.callWithThinkOk).toBe(false)
  })

  it('classifyThinking covers each kind', () => {
    const base = {
      content: '',
      calls: [],
      stats: undefined,
      error: undefined,
      truncated: false,
      elapsedMs: 0,
    }
    expect(classifyThinking({ ...base, thinking: '' }, { ...base, thinking: 'x' })).toBe('optional')
    expect(classifyThinking({ ...base, thinking: '' }, { ...base, thinking: '' })).toBe('none')
    expect(classifyThinking({ ...base, thinking: 'x' }, { ...base, thinking: 'x' })).toBe('forced')
  })
})

describe('T9 context stress', () => {
  it('only targets sizes at or below numCtx', () => {
    expect(contextTargets(16384)).toEqual([8192, 15564])
    expect(contextTargets(32768)).toEqual([8192, 16384, 31129])
    expect(contextTargets(65536)).toEqual([8192, 16384, 32768, 62259])
    expect(contextTargets(8192)).toEqual([7782])
    expect(contextTargets(1000)).toEqual([])
    for (const n of [4096, 16384, 100_000])
      expect(Math.max(...contextTargets(n))).toBeLessThanOrEqual(n)
  })

  it('finds the largest good prompt and never sends more than numCtx', async () => {
    const { ctx, provider } = makeContext(idealScript, { numCtx: 16384 })
    const out = await runT9(ctx)
    expect(out.pass).toBe(true)
    const useful = out.measure.maxUsefulCtxTokens as number
    expect(useful).toBeGreaterThan(14000)
    expect(useful).toBeLessThanOrEqual(16384)
    expect(provider.requests.every((r) => r.numCtx === 16384)).toBe(true)
    const biggest = Math.max(
      ...provider.requests.map((r) => r.messages.reduce((n, m) => n + m.content.length, 0)),
    )
    expect(biggest / 3.5).toBeLessThanOrEqual(16384)
  })

  it('stops at the first failure and keeps the earlier good size', async () => {
    const script: Script = (r) =>
      lastUser(r).length > 40_000 ? reply({ content: 'lost the thread' }) : idealScript(r)
    const out = await runT9(makeContext(script, { numCtx: 32768 }).ctx)
    expect(out.pass).toBe(true)
    expect(out.measure.maxUsefulCtxTokens).toBeLessThan(10000)
    expect((out.measure.rows as unknown[]).length).toBe(2)
  })

  it('fails when even the smallest size fails', async () => {
    const script: Script = (r) =>
      lastUser(r).includes('long log') ? reply({ content: 'nope' }) : idealScript(r)
    const out = await runT9(makeContext(script).ctx)
    expect(out.pass).toBe(false)
    expect(out.measure.maxUsefulCtxTokens).toBe(0)
  })

  it('counts a slow step as not useful and stops', async () => {
    const out = await runT9(
      makeContext(idealScript, {
        clock: {
          now: (() => {
            let t = 0
            return () => (t += 70_000)
          })(),
        },
      }).ctx,
    )
    expect(out.measure.maxUsefulCtxTokens).toBe(0)
  })

  it('refuses to run when numCtx is too small to test', async () => {
    const { ctx, provider } = makeContext(idealScript, { numCtx: 1000 })
    const out = await runT9(ctx)
    expect(out.pass).toBe(false)
    expect(provider.requests).toHaveLength(0)
  })

  it('uses a default character ratio when the runtime reports no prompt tokens', async () => {
    const script: Script = (r) =>
      lastUser(r).endsWith('Reply with OK.')
        ? [
            {
              type: 'done',
              stats: {
                loadDurationMs: 0,
                promptTokens: 0,
                evalTokens: 0,
                totalDurationMs: 0,
                doneReason: 'stop',
              },
            },
          ]
        : idealScript(r)
    const out = await runT9(makeContext(script).ctx)
    expect(out.measure.charsPerToken).toBe(3.5)
  })
})

describe('T10 vision', () => {
  it('passes when the model names a red circle, and sends an image', async () => {
    const { ctx, provider } = makeContext(idealScript)
    expect((await runT10(ctx)).pass).toBe(true)
    expect(provider.requests[0]?.messages[0]).toMatchObject({ role: 'user' })
  })

  it('fails on a wrong description', async () => {
    expect((await runT10(makeContext(() => reply({ content: 'A blue square.' })).ctx)).pass).toBe(
      false,
    )
  })

  it('has a skipped result with pass null', () => {
    expect(skippedT10()).toMatchObject({ id: 'T10', pass: null })
  })
})
