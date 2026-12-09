import { describe, expect, it } from 'vitest'
import {
  checkHost,
  dedupeResults,
  isHttpUrl,
  isPrivateAddress,
  isPrivateHost,
  normalizeUrl,
  type LookupAll,
} from './url.js'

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
    'localhost.',
    'LOCALHOST',
    'a.localhost',
    '127.0.0.1',
    '127.8.8.8',
    '0.0.0.0',
    '10.1.2.3',
    '192.168.0.9',
    '172.16.0.1',
    '172.20.1.1',
    '172.31.255.255',
    '169.254.169.254',
    '100.64.0.1',
    '100.127.255.254',
    '255.255.255.255',
    '224.0.0.1',
    '239.1.2.3',
    '[::1]',
    '::1',
    '[::]',
    '[::ffff:7f00:1]',
    '[::ffff:127.0.0.1]',
    '[::ffff:a00:1]',
    '[::ffff:c0a8:1]',
    '[::ffff:169.254.169.254]',
    '[::7f00:1]',
    '[::127.0.0.1]',
    '[fc00::1]',
    '[fd12:3456::1]',
    '[fe80::1]',
    '[febf::1]',
    '[ff02::1]',
    '[64:ff9b::7f00:1]',
    '[2002:7f00:1::]',
    'nas.local',
    'box.internal',
    'localhost.localdomain',
  ])('treats %s as private', (host) => {
    expect(isPrivateHost(host)).toBe(true)
  })
  it.each([
    'example.com',
    'example.com.',
    '172.32.0.1',
    '172.15.0.1',
    '100.63.255.255',
    '100.128.0.1',
    '8.8.8.8',
    '[2606:4700:4700::1111]',
    '[::ffff:808:808]',
    '[::ffff:8.8.8.8]',
  ])('treats %s as public', (host) => {
    expect(isPrivateHost(host)).toBe(false)
  })
})

describe('isPrivateAddress', () => {
  it('reads IPv4 and IPv6 addresses and ignores names', () => {
    expect(isPrivateAddress('10.0.0.1')).toBe(true)
    expect(isPrivateAddress('fe80::1%en0')).toBe(true)
    expect(isPrivateAddress('93.184.216.34')).toBe(false)
    expect(isPrivateAddress('example.com')).toBe(false)
  })
})

describe('checkHost (DNS)', () => {
  const answer =
    (...addresses: string[]): LookupAll =>
    () =>
      Promise.resolve(
        addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
      )

  it('refuses a name that resolves to a private address', async () => {
    expect(await checkHost('evil.test', answer('127.0.0.1'))).toMatch(/private/)
    expect(await checkHost('evil.test', answer('::ffff:7f00:1'))).toMatch(/private/)
  })
  it('refuses when ANY answer is private', async () => {
    expect(await checkHost('mixed.test', answer('93.184.216.34', '10.0.0.5'))).toMatch(/private/)
  })
  it('allows a name that resolves only to public addresses', async () => {
    expect(
      await checkHost('ok.test', answer('93.184.216.34', '2606:4700:4700::1111')),
    ).toBeUndefined()
  })
  it('checks literals without a lookup and refuses private names outright', async () => {
    const never: LookupAll = () => Promise.reject(new Error('should not look up'))
    expect(await checkHost('[::ffff:7f00:1]', never)).toMatch(/private/)
    expect(await checkHost('localhost.', never)).toMatch(/private/)
    expect(await checkHost('8.8.8.8', never)).toBeUndefined()
  })
  it('leaves a failed lookup to the connection, which pins and fails closed', async () => {
    const down: LookupAll = () => Promise.reject(new Error('ENOTFOUND'))
    expect(await checkHost('gone.test', down)).toBeUndefined()
  })
})
