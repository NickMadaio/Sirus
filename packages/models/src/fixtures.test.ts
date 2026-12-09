import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { anyOfActionSchema, flatActionSchema } from './action-schema.js'
import { FAKE_TOOLS, pickTools } from './fake-tools.js'
import { filler, NEEDLE_CODE } from './haystack.js'
import { redCirclePngBase64 } from './image.js'

describe('filler', () => {
  it('is deterministic per salt and differs between salts', () => {
    expect(filler(500, 'a')).toBe(filler(500, 'a'))
    expect(filler(500, 'a')).not.toBe(filler(500, 'b'))
  })

  it('reaches the requested size', () => {
    expect(filler(3000, 's').length).toBeGreaterThanOrEqual(3000)
  })

  it('hides the needle only when asked, near the requested spot', () => {
    expect(filler(2000, 's')).not.toContain(NEEDLE_CODE)
    const text = filler(2000, 's', 0.1)
    expect(text).toContain(NEEDLE_CODE)
    expect(text.indexOf(NEEDLE_CODE)).toBeLessThan(text.length / 2)
  })
})

describe('redCirclePngBase64', () => {
  it('is a valid PNG with a red centre and white corner', () => {
    const png = Buffer.from(redCirclePngBase64(), 'base64')
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    const idat = png.indexOf('IDAT')
    const length = png.readUInt32BE(idat - 4)
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + length))
    const rowBytes = 96 * 3 + 1
    const pixel = (x: number, y: number): number[] => [
      ...raw.subarray(y * rowBytes + 1 + x * 3, y * rowBytes + 4 + x * 3),
    ]
    expect(pixel(48, 48)).toEqual([255, 0, 0])
    expect(pixel(0, 0)).toEqual([255, 255, 255])
  })
})

describe('action schemas', () => {
  const tools = pickTools('get_weather', 'add')

  it('anyOf form has one branch per tool plus a final branch and an object root', () => {
    const schema = anyOfActionSchema(tools) as { type: string; anyOf: unknown[] }
    expect(schema.type).toBe('object')
    expect(schema.anyOf).toHaveLength(3)
  })

  it('flat form lists the tool names', () => {
    expect(JSON.stringify(flatActionSchema(tools))).toContain('get_weather')
  })
})

describe('FAKE_TOOLS', () => {
  it('has short descriptions and object parameters', () => {
    for (const tool of Object.values(FAKE_TOOLS)) {
      expect(tool.description.split(' ').length).toBeLessThan(25)
      expect(tool.parameters.type).toBe('object')
    }
  })
})
