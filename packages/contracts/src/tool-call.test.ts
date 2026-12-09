import { describe, expect, it } from 'vitest'
import { ToolCallSchema } from './tool-call.js'

const call = { id: 'call_1', name: 'get_weather', arguments: { city: 'Paris' } }

describe('ToolCallSchema', () => {
  it('accepts a call with object arguments', () => {
    expect(ToolCallSchema.parse(call)).toEqual(call)
  })

  it('accepts empty arguments', () => {
    expect(ToolCallSchema.parse({ ...call, arguments: {} }).arguments).toEqual({})
  })

  it.each([
    ['string arguments', { arguments: '{"city":"Paris"}' }],
    ['array arguments', { arguments: ['Paris'] }],
    ['missing id', { id: undefined }],
    ['bad name', { name: 'get weather' }],
  ])('rejects %s', (_label, patch) => {
    expect(ToolCallSchema.safeParse({ ...call, ...patch }).success).toBe(false)
  })
})
