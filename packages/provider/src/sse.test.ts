import { describe, expect, it } from 'vitest'
import { sseEvents } from './sse.js'

// eslint-disable-next-line @typescript-eslint/require-await
async function* from(lines: readonly string[]): AsyncGenerator<string> {
  for (const line of lines) yield line
}

async function events(lines: readonly string[]): Promise<readonly string[]> {
  const out: string[] = []
  for await (const data of sseEvents(from(lines))) out.push(data)
  return out
}

describe('sseEvents', () => {
  it('joins the data fields of one event with a newline', async () => {
    expect(await events(['data: {"a":', 'data: 1}', ''])).toEqual(['{"a":\n1}'])
  })

  it('keeps events apart at blank lines', async () => {
    expect(await events(['data: one', '', 'data: two', ''])).toEqual(['one', 'two'])
  })

  it('ignores comments and other fields, and drops one leading space only', async () => {
    expect(await events([': ping', 'event: x', 'id: 3', 'data:  two spaces', ''])).toEqual([
      ' two spaces',
    ])
  })

  it('yields a last event that has no closing blank line', async () => {
    expect(await events(['data: [DONE]'])).toEqual(['[DONE]'])
  })

  it('yields an empty data event as an empty string, and nothing for a bare blank line', async () => {
    expect(await events(['', 'data:', ''])).toEqual([''])
  })
})
