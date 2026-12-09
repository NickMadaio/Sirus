import { describe, expect, it } from 'vitest'
import { wikiTargetKey } from './brain-schemas.js'
import { createAppClient } from './client.js'
import { fakeFetch } from './fixtures.js'

const base = { baseUrl: 'http://127.0.0.1:9', token: 'tok' }

describe('brain client', () => {
  it('sends the search text and limit, and leaves empty ones off', async () => {
    const { fetch, calls } = fakeFetch(200, { notes: [] })
    const { brain } = createAppClient({ ...base, fetch })
    await brain.notes({ q: 'tomato', limit: 20 })
    await brain.notes({ q: '' })
    await brain.notes()
    expect(calls.map((c) => c.url.replace(base.baseUrl, ''))).toEqual([
      '/api/brain/notes?q=tomato&limit=20',
      '/api/brain/notes',
      '/api/brain/notes',
    ])
  })

  it('encodes the note path in the query', async () => {
    const note = {
      path: 'A B/c.md',
      title: 'c',
      tags: [],
      body: '',
      truncated: false,
      modifiedMs: 1,
      links: [],
    }
    const { fetch, calls } = fakeFetch(200, note)
    const { brain } = createAppClient({ ...base, fetch })
    expect((await brain.note('A B/c.md')).title).toBe('c')
    await brain.backlinks('A B/c.md').catch(() => undefined)
    expect(calls[0]?.url).toBe(`${base.baseUrl}/api/brain/note?path=A+B%2Fc.md`)
    expect(calls[1]?.url).toContain('/api/brain/backlinks?path=')
  })

  it('reads both shapes of the brain summary', async () => {
    const up = fakeFetch(200, { available: true, path: '/b', noteCount: 3, readOnly: false })
    expect((await createAppClient({ ...base, fetch: up.fetch }).brain.info()).available).toBe(true)
    const down = fakeFetch(200, { available: false, reason: 'No brain yet.' })
    expect((await createAppClient({ ...base, fetch: down.fetch }).brain.info()).available).toBe(
      false,
    )
  })

  it('keys link targets like the core does', () => {
    expect(wikiTargetKey('Folder\\Note.md#Part|alias')).toBe('folder/note')
    expect(wikiTargetKey('  Beta ')).toBe('beta')
  })
})
