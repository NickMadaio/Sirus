import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { isSirusError } from '@sirus/contracts'
import { createPinnedFetch } from './pinned-fetch.js'
import type { LookupAll } from './url.js'

let server: Server | undefined
afterEach(() => {
  server?.close()
  server = undefined
})

async function serve(
  handler: Parameters<typeof createServer>[1],
): Promise<{ port: number; hosts: string[] }> {
  const hosts: string[] = []
  const created = createServer((req, res) => {
    hosts.push(req.headers.host ?? '')
    return handler?.(req, res)
  })
  server = created
  await new Promise<void>((resolve) => created.listen(0, '127.0.0.1', resolve))
  return { port: (created.address() as AddressInfo).port, hosts }
}

const answer =
  (address: string): LookupAll =>
  () =>
    Promise.resolve([{ address, family: 4 }])

describe('createPinnedFetch', () => {
  it('refuses private IP literals and private names without connecting', async () => {
    const { port, hosts } = await serve((_req, res) => res.end('secret'))
    const fetch = createPinnedFetch({ lookup: answer('93.184.216.34') })
    for (const url of [
      `http://127.0.0.1:${String(port)}/`,
      `http://[::ffff:7f00:1]:${String(port)}/`,
      `http://localhost.:${String(port)}/`,
    ]) {
      await expect(fetch(url)).rejects.toSatisfy(
        (e) => isSirusError(e) && e.code === 'policy_denied',
      )
    }
    expect(hosts).toEqual([])
  })

  it('refuses a name that resolves to a private address', async () => {
    const { port, hosts } = await serve((_req, res) => res.end('secret'))
    const fetch = createPinnedFetch({ lookup: answer('127.0.0.1') })
    await expect(fetch(`http://evil.test:${String(port)}/`)).rejects.toSatisfy(
      (e) => isSirusError(e) && e.code === 'policy_denied',
    )
    expect(hosts).toEqual([])
  })

  it('connects to the vetted address, looks up again on every request, and catches rebinding', async () => {
    const { port, hosts } = await serve((_req, res) => res.end('hello'))
    let answers = ['127.0.0.1', '10.9.9.9']
    const lookup: LookupAll = () => {
      const address = answers.shift() ?? '10.9.9.9'
      return Promise.resolve([{ address, family: 4 }])
    }
    // Loopback is allowed here only to prove the connection goes to the looked-up address.
    const fetch = createPinnedFetch({ lookup, isBlocked: (a) => a === '10.9.9.9' })
    const first = await fetch(`http://pinned.test:${String(port)}/`)
    expect(await first.text()).toBe('hello')
    expect(hosts).toEqual([`pinned.test:${String(port)}`])
    answers = ['10.9.9.9']
    await expect(fetch(`http://pinned.test:${String(port)}/`)).rejects.toSatisfy(
      (e) => isSirusError(e) && e.code === 'policy_denied',
    )
    expect(hosts).toHaveLength(1)
  })

  it('returns redirects untouched for manual mode and decodes gzip', async () => {
    const { port } = await serve((req, res) => {
      if (req.url === '/go') {
        res.writeHead(302, { location: '/there' }).end()
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' })
      res.end(gzipSync('zipped'))
    })
    const fetch = createPinnedFetch({ lookup: answer('127.0.0.1'), isBlocked: () => false })
    const base = `http://t.test:${String(port)}`
    const moved = await fetch(`${base}/go`, { redirect: 'manual' })
    expect(moved.status).toBe(302)
    expect(moved.headers.get('location')).toBe('/there')
    const body = await fetch(`${base}/zip`)
    expect(await body.text()).toBe('zipped')
  })

  it('follows redirects itself when asked, checking every hop', async () => {
    const { port } = await serve((req, res) => {
      if (req.url === '/go') res.writeHead(302, { location: 'http://other.test:1/x' }).end()
      else res.end('x')
    })
    const lookup: LookupAll = (host) =>
      Promise.resolve([{ address: host === 'other.test' ? '10.0.0.1' : '127.0.0.1', family: 4 }])
    const fetch = createPinnedFetch({ lookup, isBlocked: (a) => a.startsWith('10.') })
    await expect(fetch(`http://t.test:${String(port)}/go`)).rejects.toSatisfy(
      (e) => isSirusError(e) && e.code === 'policy_denied',
    )
  })
})
