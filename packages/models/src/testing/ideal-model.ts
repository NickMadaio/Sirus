/** A scripted "perfect" model: passes every probe test. Tests wrap it to break one thing. */
import type { ChatMessage, ChatRequest } from '@sirus/contracts'
import { reply, type Reply } from './scripted-provider.js'

const CHARS_PER_TOKEN = 3.5

function lastUser(request: ChatRequest): string {
  const found = [...request.messages].reverse().find((m) => m.role === 'user')
  return found?.content ?? ''
}

function system(request: ChatRequest): string {
  const found = request.messages.find((m) => m.role === 'system')
  return found?.content ?? ''
}

const hasToolResult = (messages: readonly ChatMessage[]): boolean =>
  messages.some((m) => m.role === 'tool')

function promptChars(request: ChatRequest): number {
  return request.messages.reduce((sum, m) => sum + m.content.length, 0)
}

function jsonAnswer(prompt: string): string {
  if (/weather/i.test(prompt))
    return JSON.stringify({ tool: 'get_weather', args: { city: 'Oslo' } })
  if (prompt.includes('17 plus 25')) return JSON.stringify({ tool: 'add', args: { a: 17, b: 25 } })
  if (prompt.includes('Search the docs'))
    return JSON.stringify({ tool: 'search_docs', args: { query: 'refund policy' } })
  if (prompt.includes('Open the file'))
    return JSON.stringify({ tool: 'read_file', args: { path: '/data/a.txt' } })
  return JSON.stringify({ final: 'Hello!' })
}

function textAnswer(prompt: string): string {
  if (/weather/i.test(prompt)) return 'CALL: {"name":"get_weather","arguments":{"city":"Oslo"}}'
  if (prompt.includes('17 plus 25')) return 'CALL: {"name":"add","arguments":{"a":17,"b":25}}'
  if (prompt.includes('Search the docs'))
    return 'CALL: {"name":"search_docs","arguments":{"query":"refund"}}'
  if (prompt.includes('Open the file'))
    return 'CALL: {"name":"read_file","arguments":{"path":"/data/a.txt"}}'
  return 'CALL: {"name":"lookup_price","arguments":{"product":"gizmo"}}'
}

function speedReply(prompt: string): Reply | undefined {
  if (prompt.startsWith('Count from 1 to 60')) {
    return reply({
      content: '1\n2\n3',
      stats: { loadDurationMs: 1500, evalTokens: 120, evalDurationMs: 4000 },
    })
  }
  if (prompt.endsWith('Reply with the single word OK.')) {
    return reply({ content: 'OK', stats: { promptTokens: 700, promptEvalDurationMs: 1000 } })
  }
  return undefined
}

function contextReply(request: ChatRequest, prompt: string): Reply | undefined {
  const promptTokens = Math.round(promptChars(request) / CHARS_PER_TOKEN)
  if (prompt.includes('Here is a long log')) {
    return reply({ calls: [['open_vault', { code: '7413-ZETA' }]], stats: { promptTokens } })
  }
  if (prompt.endsWith('Reply with OK.')) return reply({ content: 'OK', stats: { promptTokens } })
  return undefined
}

function toolReply(request: ChatRequest, prompt: string): Reply | undefined {
  if (!request.tools) return undefined
  if (prompt.includes('Luigi')) {
    const args = {
      restaurant: "Luigi's",
      party_size: 4,
      outdoor: true,
      seating: 'booth',
      dietary: ['vegetarian', 'gluten-free'],
    }
    return reply({ calls: [['book_table', args]] })
  }
  if (prompt.includes('Sushi Go')) {
    const args = {
      restaurant: 'Sushi Go',
      party_size: 2,
      outdoor: false,
      seating: 'bar',
      dietary: [],
    }
    return reply({ calls: [['book_table', args]] })
  }
  if (prompt.includes('Paris and in Tokyo')) {
    return reply({
      calls: [
        ['get_weather', { city: 'Paris' }],
        ['get_weather', { city: 'Tokyo' }],
      ],
    })
  }
  if (prompt.includes('convert that price')) {
    return hasToolResult(request.messages)
      ? reply({ calls: [['convert_currency', { amount: 12.5, from: 'USD', to: 'EUR' }]] })
      : reply({ calls: [['lookup_price', { product: 'widget' }]] })
  }
  if (/weather|hot is it/i.test(prompt))
    return reply({ calls: [['get_weather', { city: 'Paris' }]] })
  return undefined
}

function plainReply(request: ChatRequest, prompt: string): Reply {
  if (request.messages.some((m) => m.role === 'user' && m.images))
    return reply({ content: 'A red circle.' })
  if (prompt.includes('2+2')) return reply({ content: '2+2 is 4.' })
  if (prompt.includes('17 times 23')) {
    return request.think === true
      ? reply({ thinking: 'Let me work it out.', content: '391', stats: { evalTokens: 300 } })
      : reply({ content: '391', stats: { evalTokens: 5 } })
  }
  if (request.format !== undefined) return reply({ content: jsonAnswer(prompt) })
  if (system(request).includes('CALL:')) return reply({ content: textAnswer(prompt) })
  return reply({ content: 'OK' })
}

/** The script of a model that passes every test (and reports vision if asked with an image). */
export function idealScript(request: ChatRequest): Reply {
  const prompt = lastUser(request)
  return (
    speedReply(prompt) ??
    contextReply(request, prompt) ??
    toolReply(request, prompt) ??
    plainReply(request, prompt)
  )
}
