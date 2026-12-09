import { describe, expect, it } from 'vitest'
import { ToolNameSchema, ToolSpecSchema } from './tool-spec.js'

const spec = {
  name: 'get_weather',
  description: 'Current weather for a city.',
  parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
}

describe('ToolNameSchema', () => {
  it.each(['read', 'get_weather', 'files.read', 'web-search', 'a1'])('accepts %s', (name) => {
    expect(ToolNameSchema.parse(name)).toBe(name)
  })

  it.each(['', '1read', 'has space', 'x'.repeat(65), 'ok!'])('rejects %j', (name) => {
    expect(ToolNameSchema.safeParse(name).success).toBe(false)
  })
})

describe('ToolSpecSchema', () => {
  it('accepts a spec with an object parameter schema', () => {
    expect(ToolSpecSchema.parse(spec)).toEqual(spec)
  })

  it.each([
    ['empty description', { description: '' }],
    ['non-object parameters', { parameters: { type: 'string' } }],
    ['unknown key', { extra: 1 }],
  ])('rejects %s', (_label, patch) => {
    expect(ToolSpecSchema.safeParse({ ...spec, ...patch }).success).toBe(false)
  })
})
