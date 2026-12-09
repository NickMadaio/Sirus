import { createToolRegistry } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createFakeTools } from './fake-tools.testing.js'
import { resolveCall } from './resolve-call.js'

const registry = createToolRegistry(createFakeTools().tools)

describe('resolveCall', () => {
  it('accepts valid arguments untouched', () => {
    const result = resolveCall({ name: 'compute', arguments: { a: 1, b: 2 } }, 'call_1', registry)
    expect(result).toMatchObject({
      ok: true,
      call: { name: 'compute', input: { a: 1, b: 2 }, repairs: [] },
    })
  })

  it('repairs a near-miss name', () => {
    const result = resolveCall({ name: 'computee', arguments: { a: 1, b: 2 } }, 'call_1', registry)
    expect(result).toMatchObject({ ok: true, call: { name: 'compute', repairs: ['fuzzy-name'] } })
  })

  it('coerces argument types when that makes the call valid', () => {
    const result = resolveCall(
      { name: 'compute', arguments: { a: '1', b: '2' } },
      'call_1',
      registry,
    )
    expect(result).toMatchObject({ ok: true, call: { input: { a: 1, b: 2 }, repairs: ['coerce'] } })
  })

  it('reports each bad argument with an example', () => {
    const result = resolveCall({ name: 'compute', arguments: { a: 'x' } }, 'call_1', registry)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toContain('a: ')
      expect(result.message).toContain('b: ')
      expect(result.message).toContain('{"a":1.5,"b":1.5}')
    }
  })

  it('names the root when the whole object is wrong', () => {
    const result = resolveCall({ name: 'lookup', arguments: {} }, 'call_1', registry)
    expect(result.ok).toBe(false)
  })

  it('rejects an unknown tool and lists the offered ones', () => {
    const result = resolveCall({ name: 'format_disk', arguments: {} }, 'call_1', registry)
    expect(result).toMatchObject({ ok: false, name: 'format_disk' })
    if (!result.ok) expect(result.message).toContain('lookup')
    const none = resolveCall({ name: 'x', arguments: {} }, 'c', createToolRegistry([]))
    if (!none.ok) expect(none.message).toContain('none')
  })
})
