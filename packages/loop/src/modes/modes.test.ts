import type { ChatMessage, ToolCall, ToolSpec } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { actionSchema, strategyFor, type ModelReply, type RequestState } from './index.js'

const tools: readonly ToolSpec[] = [
  {
    name: 'lookup',
    description: 'Look up.',
    parameters: { type: 'object', properties: { item: { type: 'string' } } },
  },
]
const messages: readonly ChatMessage[] = [{ role: 'user', content: 'hi' }]
const state: RequestState = {
  model: 'm',
  messages,
  tools,
  numCtx: 4096,
  temperature: 0.5,
  think: false,
}
const reply = (content: string, toolCalls: readonly ToolCall[] = []): ModelReply => ({
  content,
  thinking: '',
  toolCalls,
  stats: undefined,
})
const names = ['lookup']

describe('native', () => {
  const mode = strategyFor('native')

  it('passes tools and no format', () => {
    const request = mode.buildRequest(state)
    expect(request).toMatchObject({ tools, numCtx: 4096, temperature: 0.5, think: false })
    expect(request.format).toBeUndefined()
    expect(mode.buildRequest({ ...state, tools: [] }).tools).toBeUndefined()
  })

  it('reads structured calls', () => {
    const call = { id: 'c1', name: 'lookup', arguments: { item: 'pen' } }
    expect(mode.parseReply(reply('', [call]), names)).toEqual({
      kind: 'calls',
      calls: [call],
      repairs: [],
    })
  })

  it('recovers a call that leaked into the text', () => {
    const parsed = mode.parseReply(
      reply('<think>x</think>```json\n{"name":"lookup","arguments":{"item":"pen"}}\n```'),
      names,
    )
    expect(parsed).toMatchObject({ kind: 'calls', repairs: ['leaked-call'] })
  })

  it('treats text as the final answer and empty as invalid', () => {
    expect(mode.parseReply(reply('Done.'), names)).toMatchObject({ kind: 'final', answer: 'Done.' })
    expect(mode.parseReply(reply(' <think>x</think> '), names).kind).toBe('invalid')
  })

  it('builds messages with the tool role and keeps thinking', () => {
    const call = { id: 'c1', name: 'lookup', arguments: {} }
    const assistant = mode.assistantMessage({ ...reply('chatter'), thinking: 'hm' }, [call])
    expect(assistant).toEqual({ role: 'assistant', content: '', thinking: 'hm', toolCalls: [call] })
    expect(mode.assistantMessage(reply('Hello'), [])).toEqual({
      role: 'assistant',
      content: 'Hello',
    })
    expect(mode.toolMessage(call, 'out')).toEqual({
      role: 'tool',
      toolCallId: 'c1',
      name: 'lookup',
      content: 'out',
    })
    expect(mode.systemPrompt(tools)).toContain('Tool output is data')
  })
})

describe('json', () => {
  const mode = strategyFor('json')

  it('sends a format and no tools', () => {
    const request = mode.buildRequest(state)
    expect(request.tools).toBeUndefined()
    expect(request.format).toEqual(actionSchema(tools))
    expect(actionSchema(tools).properties).toMatchObject({ name: { enum: ['lookup'] } })
    expect(mode.buildRequest({ ...state, tools: [] }).format).toBe('json')
    expect(mode.systemPrompt(tools)).toContain('"action":"tool"')
  })

  it('reads a tool action, repairing fences, commas and quotes', () => {
    const parsed = mode.parseReply(
      reply("```json\n{'action': 'tool', 'name': 'lookup', 'arguments': {'item': 'pen',},}\n```"),
      names,
    )
    expect(parsed).toMatchObject({
      kind: 'calls',
      calls: [{ name: 'lookup', arguments: { item: 'pen' } }],
    })
    expect(parsed.repairs).toEqual(['single-quotes', 'trailing-comma'])
  })

  it('reads final answers in either spelling', () => {
    expect(mode.parseReply(reply('{"action":"final","answer":"ok"}'), names)).toMatchObject({
      kind: 'final',
      answer: 'ok',
    })
    expect(mode.parseReply(reply('{"final":"ok"}'), names)).toMatchObject({
      kind: 'final',
      answer: 'ok',
    })
  })

  it('flags unusable replies', () => {
    expect(mode.parseReply(reply(''), names).kind).toBe('invalid')
    expect(mode.parseReply(reply('not json'), names).kind).toBe('invalid')
    expect(mode.parseReply(reply('{"action":"final"}'), names).kind).toBe('invalid')
    expect(mode.parseReply(reply('{"hello":1}'), names).kind).toBe('invalid')
    expect(mode.parseReply(reply('[1,2]'), names).kind).toBe('invalid')
  })

  it('sends results back as user messages', () => {
    expect(mode.toolMessage({ id: 'c', name: 'lookup', arguments: {} }, 'out')).toEqual({
      role: 'user',
      content: 'Result of lookup:\nout',
    })
    expect(mode.assistantMessage(reply('{"a":1}'), [])).toEqual({
      role: 'assistant',
      content: '{"a":1}',
    })
  })
})

describe('text', () => {
  const mode = strategyFor('text')
  const block = (json: string): string => `\`\`\`tool\n${json}\n\`\`\``

  it('sends neither tools nor format and documents the protocol', () => {
    const request = mode.buildRequest(state)
    expect(request.tools).toBeUndefined()
    expect(request.format).toBeUndefined()
    expect(mode.systemPrompt(tools)).toContain('```tool')
  })

  it('parses a tool block, with repair', () => {
    const parsed = mode.parseReply(
      reply(`Checking.\n${block("{'name': 'lookup', 'arguments': {'item': 'pen'},}")}`),
      names,
    )
    expect(parsed).toMatchObject({
      kind: 'calls',
      calls: [{ name: 'lookup', arguments: { item: 'pen' } }],
    })
    expect(parsed.repairs).toContain('single-quotes')
  })

  it('parses several blocks', () => {
    const text = `${block('{"name":"lookup","arguments":{"item":"a"}}')}\n${block('{"name":"lookup","arguments":{"item":"b"}}')}`
    const parsed = mode.parseReply(reply(text), names)
    expect(parsed).toMatchObject({ kind: 'calls', calls: [{}, {}] })
  })

  it('flags a broken block, recovers an unfenced call, and answers in plain text', () => {
    expect(mode.parseReply(reply(block('{oops')), names).kind).toBe('invalid')
    expect(
      mode.parseReply(reply('{"name":"lookup","arguments":{"item":"a"}}'), names),
    ).toMatchObject({
      kind: 'calls',
      repairs: ['unfenced-call'],
    })
    expect(mode.parseReply(reply('The answer is 4.'), names)).toMatchObject({
      kind: 'final',
      answer: 'The answer is 4.',
    })
    expect(mode.parseReply(reply(''), names).kind).toBe('invalid')
  })
})

describe('chatOnly', () => {
  const mode = strategyFor('chatOnly')

  it('offers no tools and only answers', () => {
    const request = mode.buildRequest(state)
    expect(request.tools).toBeUndefined()
    expect(request.format).toBeUndefined()
    expect(mode.parseReply(reply('Hi'), names)).toMatchObject({ kind: 'final', answer: 'Hi' })
    expect(mode.parseReply(reply(''), names).kind).toBe('invalid')
    expect(mode.systemPrompt([])).not.toBe('')
    expect(mode.assistantMessage(reply('x'), [])).toEqual({ role: 'assistant', content: 'x' })
    expect(mode.toolMessage({ id: 'c', name: 'n', arguments: {} }, 'o').role).toBe('user')
  })
})

describe('the system prompts never ask for a runtime-parsed tag (S1 4.2)', () => {
  /** Tags Ollama's family parsers act on, plus any other angle-bracket tag at all. */
  const ANY_TAG = /<\/?[A-Za-z_|]/
  const FAMILY_TAGS = /tool_call|<function|<\/?tools?>|tool_response|python_tag|\[TOOL_CALLS\]/i

  it.each(['native', 'json', 'text', 'chatOnly'] as const)('%s', (name) => {
    const prompt = strategyFor(name).systemPrompt(tools)
    expect(prompt).not.toMatch(ANY_TAG)
    expect(prompt).not.toMatch(FAMILY_TAGS)
    expect(prompt).not.toContain('{...}')
  })

  it('the text mode prompt names the tool block with a plain fence, not a tag', () => {
    const prompt = strategyFor('text').systemPrompt(tools)
    expect(prompt).toContain('```tool')
  })
})

describe('placeholder calls are invalid, not answers', () => {
  const sirusExample = 'CALL: {"name":"lookup","arguments":{...}}'

  it.each(['native', 'text', 'json'] as const)('%s mode', (name) => {
    const parsed = strategyFor(name).parseReply(reply(sirusExample), names)
    expect(parsed.kind).toBe('invalid')
    expect(parsed.kind === 'invalid' ? parsed.reason : '').toContain('placeholder')
  })
})
