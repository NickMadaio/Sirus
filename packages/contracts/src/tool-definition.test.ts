import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { isSirusError } from './errors.js'
import { nullTraceSink } from './trace.js'
import { defineTool, type ToolContext, type ToolDefinition } from './tool-definition.js'
import { toolOk } from './tool-result.js'

const weather = defineTool({
  name: 'get_weather',
  description: 'Current weather for a city.',
  inputSchema: z.strictObject({ city: z.string().min(1), unit: z.enum(['c', 'f']).optional() }),
  tier: 'auto',
  sideEffects: 'none',
  timeoutMs: 5000,
  run: (input) => Promise.resolve(toolOk(`Sunny in ${input.city}`, { data: { tempC: 21 } })),
})

const ctx: ToolContext = {
  signal: new AbortController().signal,
  turnId: 'turn_1',
  callId: 'call_1',
  cwd: '/work',
  trace: nullTraceSink,
}

describe('defineTool', () => {
  it('derives the spec parameters from the input schema', () => {
    expect(weather.spec.name).toBe('get_weather')
    expect(weather.spec.parameters).toMatchObject({
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city'],
    })
    expect(weather.spec.parameters).not.toHaveProperty('$schema')
  })

  it('keeps tier, side effects and timeout', () => {
    expect([weather.tier, weather.sideEffects, weather.timeoutMs]).toEqual(['auto', 'none', 5000])
  })

  it('runs with parsed input', async () => {
    const input = weather.inputSchema.parse({ city: 'Paris' })
    await expect(weather.run(input, ctx)).resolves.toMatchObject({ content: 'Sunny in Paris' })
  })

  it('returns a frozen definition', () => {
    expect(Object.isFrozen(weather)).toBe(true)
  })

  it('infers input and data types', () => {
    expectTypeOf(weather).toEqualTypeOf<
      ToolDefinition<{ city: string; unit?: 'c' | 'f' | undefined }, { tempC: number }>
    >()
    expectTypeOf(weather).toExtend<ToolDefinition>()
  })

  it.each([
    ['a bad name', { name: 'get weather' }],
    ['a non-object input schema', { inputSchema: z.string() }],
  ])('rejects %s', (_label, patch) => {
    let caught: unknown
    try {
      defineTool({ ...weatherOptions(), ...patch })
    } catch (error) {
      caught = error
    }
    expect(isSirusError(caught) && caught.code === 'validation').toBe(true)
  })
})

function weatherOptions(): Parameters<typeof defineTool>[0] {
  return {
    name: 'get_weather',
    description: 'Current weather for a city.',
    inputSchema: z.strictObject({ city: z.string() }),
    tier: 'auto',
    sideEffects: 'none',
    run: () => Promise.resolve(toolOk('ok')),
  }
}
