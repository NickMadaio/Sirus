import { describe, expect, it } from 'vitest'
import { streamAnswer } from './script-kit.js'

const collect = async (text: string) => {
  const pauses: number[] = []
  const out = []
  for await (const event of streamAnswer(
    {
      pause: (ms) => {
        pauses.push(ms)
        return Promise.resolve()
      },
    },
    text,
  ))
    out.push(event)
  return { out, pauses }
}

describe('streamAnswer', () => {
  it('streams the answer in small pieces that join back to the full text', async () => {
    const text = '## Short answer\n\nSmall encoders win on **accuracy per megabyte** [1].'
    const { out, pauses } = await collect(text)
    expect(out.length).toBeGreaterThan(3)
    expect(out[0]).toMatchObject({ reset: true })
    expect(out.slice(1).some((e) => 'reset' in e)).toBe(false)
    expect(out.map((e) => e.text).join('')).toBe(text)
    expect(pauses.length).toBe(out.length - 1)
  })

  it('yields nothing for an empty answer', async () => {
    expect((await collect('')).out).toEqual([])
  })
})
