import { describe, expect, it } from 'vitest'
import { dedupeResults, isHttpUrl, isPrivateHost, normalizeUrl } from './url.js'

describe('normalizeUrl', () => {
  it('strips utm parameters, click ids and fragments but keeps real parameters', () => {
    expect(normalizeUrl('https://a.com/p?utm_source=x&id=7&gclid=1#top')).toBe(
      'https://a.com/p?id=7',
    )
  })
  it('rejects relative and non-http links', () => {
    expect(normalizeUrl('/go/v1/abc')).toBeUndefined()
    expect(normalizeUrl('ftp://a.com/x')).toBeUndefined()
    expect(isHttpUrl('not a url')).toBe(false)
  })
})

describe('dedupeResults', () => {
  it('keeps the first of each normalized URL and drops unusable ones', () => {
    const base = { title: 't', snippet: '' }
    const out = dedupeResults([
      { ...base, url: 'https://a.com/x?utm_medium=m' },
      { ...base, url: 'https://a.com/x#frag' },
      { ...base, url: '/relative' },
    ])
    expect(out.map((r) => r.url)).toEqual(['https://a.com/x'])
  })
})

describe('isPrivateHost', () => {
  it.each([
    'localhost',
    '127.0.0.1',
    '10.1.2.3',
    '192.168.0.9',
    '172.20.1.1',
    '169.254.1.1',
    '[::1]',
    'nas.local',
  ])('treats %s as private', (host) => {
    expect(isPrivateHost(host)).toBe(true)
  })
  it.each(['example.com', '172.32.0.1', '8.8.8.8'])('treats %s as public', (host) => {
    expect(isPrivateHost(host)).toBe(false)
  })
})
