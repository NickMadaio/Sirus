import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { isSirusError } from './errors.js'
import { defineTool } from './tool-definition.js'
import { createToolRegistry } from './tool-registry.js'
import { toolOk } from './tool-result.js'

function fakeTool(name: string) {
  return defineTool({
    name,
    description: `Fake ${name}.`,
    inputSchema: z.strictObject({ a: z.number() }),
    tier: 'auto',
    sideEffects: 'none',
    run: (input) => Promise.resolve(toolOk(String(input.a))),
  })
}

describe('createToolRegistry', () => {
  const registry = createToolRegistry([fakeTool('add'), fakeTool('search')])

  it('lists tools in registration order', () => {
    expect(registry.list().map((tool) => tool.spec.name)).toEqual(['add', 'search'])
    expect(registry.specs().map((spec) => spec.name)).toEqual(['add', 'search'])
  })

  it('finds a tool by name', () => {
    expect(registry.get('search')?.spec.name).toBe('search')
    expect(registry.get('missing')).toBeUndefined()
  })

  it('returns frozen lists', () => {
    expect(Object.isFrozen(registry.list())).toBe(true)
    expect(Object.isFrozen(registry.specs())).toBe(true)
  })

  it('rejects duplicate names', () => {
    let caught: unknown
    try {
      createToolRegistry([fakeTool('add'), fakeTool('add')])
    } catch (error) {
      caught = error
    }
    expect(isSirusError(caught) && caught.code === 'validation').toBe(true)
  })
})
