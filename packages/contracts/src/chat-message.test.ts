import { describe, expect, it } from 'vitest'
import { ChatMessageSchema, ChatRoleSchema } from './chat-message.js'

describe('ChatMessageSchema', () => {
  it.each([
    { role: 'system', content: 'You are SIRUS.' },
    { role: 'user', content: 'Weather in Paris?' },
    { role: 'user', content: 'What shape?', images: ['iVBORw0KGgo='] },
    { role: 'assistant', content: 'It is sunny.' },
    {
      role: 'assistant',
      content: '',
      thinking: 'Need the weather tool.',
      toolCalls: [{ id: 'call_1', name: 'get_weather', arguments: { city: 'Paris' } }],
    },
    { role: 'tool', content: '{"tempC":21}', toolCallId: 'call_1', name: 'get_weather' },
  ])('accepts a $role message', (message) => {
    expect(ChatMessageSchema.parse(message)).toEqual(message)
  })

  it.each([
    ['unknown role', { role: 'developer', content: 'x' }],
    ['tool without toolCallId', { role: 'tool', content: 'x', name: 'get_weather' }],
    ['tool without name', { role: 'tool', content: 'x', toolCallId: 'call_1' }],
    ['user with toolCalls', { role: 'user', content: 'x', toolCalls: [] }],
    ['system with thinking', { role: 'system', content: 'x', thinking: 'y' }],
    ['missing content', { role: 'assistant' }],
  ])('rejects %s', (_label, message) => {
    expect(ChatMessageSchema.safeParse(message).success).toBe(false)
  })

  it('lists the four roles', () => {
    expect(ChatRoleSchema.options).toEqual(['system', 'user', 'assistant', 'tool'])
  })
})
