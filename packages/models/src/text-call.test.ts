import { describe, expect, it } from 'vitest'
import { pickTools } from './fake-tools.js'
import { parseTextCall, textProtocolPrompt } from './text-call.js'

const tools = pickTools('get_weather', 'add')

describe('parseTextCall', () => {
  it('reads the CALL: protocol line', () => {
    const call = parseTextCall('CALL: {"name":"add","arguments":{"a":1,"b":2}}', tools)
    expect(call).toEqual({ name: 'add', arguments: { a: 1, b: 2 } })
  })

  it('tolerates args, a wrong-case name and prose around the object', () => {
    const call = parseTextCall('Sure! {"name":"GET_WEATHER","args":{"city":"Oslo"}} done', tools)
    expect(call).toEqual({ name: 'get_weather', arguments: { city: 'Oslo' } })
  })

  it('parses stringified arguments', () => {
    const call = parseTextCall('{"name":"add","arguments":"{\\"a\\":1,\\"b\\":2}"}', tools)
    expect(call?.arguments).toEqual({ a: 1, b: 2 })
  })

  it('ignores thinking blocks and braces inside strings', () => {
    const text =
      '<think>{"name":"add","arguments":{}}</think>{"name":"get_weather","arguments":{"city":"a}\\"b"}}'
    expect(parseTextCall(text, tools)?.arguments).toEqual({ city: 'a}"b' })
  })

  it('returns undefined for unknown tools, bad arguments and plain text', () => {
    expect(parseTextCall('{"name":"launch","arguments":{}}', tools)).toBeUndefined()
    expect(parseTextCall('{"name":"add","arguments":"nope"}', tools)).toBeUndefined()
    expect(parseTextCall('{"name":"add","arguments":[1]}', tools)).toBeUndefined()
    expect(parseTextCall('{"name":5}', tools)).toBeUndefined()
    expect(parseTextCall('{broken', tools)).toBeUndefined()
    expect(parseTextCall('The answer is 4.', tools)).toBeUndefined()
    expect(parseTextCall('{"a": nope}', tools)).toBeUndefined()
    expect(parseTextCall('[1,2]', tools)).toBeUndefined()
  })
})

describe('textProtocolPrompt', () => {
  it('names the protocol and every tool', () => {
    const prompt = textProtocolPrompt(tools)
    expect(prompt).toContain('CALL:')
    expect(prompt).toContain('get_weather')
    expect(prompt).toContain('add')
  })
})
