import { describe, expect, it } from 'vitest'
import { filterFor, type ContentFilter } from './stream-filter.js'

/** Feed the chunks through a filter and join what it let through. */
function run(filter: ContentFilter, chunks: readonly string[]): string {
  let current = filter
  let out = ''
  for (const chunk of chunks) {
    const step = current.feed(chunk)
    out += step.text
    current = step.next
  }
  return out
}

describe('plain filter', () => {
  const plain = (): ContentFilter => filterFor('plain')

  it('passes text through and drops leading blank space', () => {
    expect(run(plain(), ['\n\n', ' Hi', ' there'])).toBe('Hi there')
  })

  it('drops a think block even when its tags are split across chunks', () => {
    const chunks = ['<th', 'ink>secret', ' plan</thi', 'nk>\n\nAnswer', ' here']
    expect(run(plain(), chunks)).toBe('Answer here')
  })

  it('holds back a possible tag start but releases it when it was not one', () => {
    expect(run(plain(), ['a <', 'b'])).toBe('a <b')
    expect(run(plain(), ['a <thin'])).toBe('a ')
  })

  it('does not mutate the filter it was given', () => {
    const first = plain()
    first.feed('one')
    expect(first.feed('one').text).toBe('one')
  })
})

describe('json answer filter', () => {
  const json = (): ContentFilter => filterFor('jsonAnswer')

  it('streams the answer string of a final reply, unescaped', () => {
    const chunks = ['{"action":"fi', 'nal","answer":"Hi', ' there\\n', 'the\\"re\\u00e9"}']
    expect(run(json(), chunks)).toBe('Hi there\nthe"reé')
  })

  it('waits out a half-written escape', () => {
    expect(run(json(), ['{"action":"final","answer":"a\\', 'u00'])).toBe('a')
    expect(run(json(), ['{"answer":"a\\u00', '41b"}'])).toBe('aAb')
  })

  it('says nothing for a tool call, even one with an answer-like argument', () => {
    const call = '{"action":"tool","name":"x","arguments":{"answer":"no"}}'
    expect(run(json(), [call.slice(0, 20), call.slice(20)])).toBe('')
  })

  it('stops at the closing quote', () => {
    expect(run(json(), ['{"action":"final","answer":"done","x":"y"}'])).toBe('done')
  })
})

describe('none filter', () => {
  it('lets nothing through', () => {
    expect(run(filterFor('none'), ['anything'])).toBe('')
  })
})
