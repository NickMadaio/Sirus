import { createServer as createHttpServer, request, type Server } from 'node:http'
import { connect as netConnect, type Socket } from 'node:net'
import { PassThrough, type Duplex } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LookupAll } from '@sirus/web'
import { startProxy, type NetworkProxy, type ProxyDeps } from './proxy.js'

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value')
  return value
}

let open: (NetworkProxy | Server)[] = []
afterEach(async () => {
  await Promise.all(
    open.map((item) =>
      'credentials' in item
        ? item.close()
        : new Promise<void>((resolve) => {
            item.close(() => {
              resolve()
            })
          }),
    ),
  )
  open = []
})

/** DNS that answers from a table; a list of tables answers differently on each call. */
function fakeDns(...tables: Record<string, readonly string[]>[]) {
  let call = 0
  const lookup = vi.fn<LookupAll>((host) => {
    const table = tables[Math.min(call, tables.length - 1)] ?? {}
    call += 1
    const found = table[host]
    if (found === undefined) return Promise.reject(new Error('ENOTFOUND'))
    return Promise.resolve(found.map((address) => ({ address, family: 4 })))
  })
  return lookup
}

/** Upstream sockets that echo what they are sent; records where the proxy connected. */
function echoUpstream() {
  const dialed: [string, number][] = []
  const connect = (address: string, port: number): Promise<Duplex> => {
    dialed.push([address, port])
    return Promise.resolve(new PassThrough())
  }
  return { dialed, connect }
}

async function proxy(deps: ProxyDeps): Promise<NetworkProxy> {
  const started = await startProxy(deps)
  open = [...open, started]
  return started
}

const auth = (p: NetworkProxy): string =>
  `Basic ${Buffer.from(`${p.credentials.username}:${p.credentials.password}`).toString('base64')}`

interface Tunnel {
  readonly status: number
  readonly socket: Socket | undefined
  readonly headers: Record<string, string | string[] | undefined>
}

function tunnel(p: NetworkProxy, target: string, credentials = auth(p)): Promise<Tunnel> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1',
      port: p.port,
      method: 'CONNECT',
      path: target,
      headers: credentials === '' ? {} : { 'proxy-authorization': credentials },
    })
    req.on('connect', (res, socket) => {
      resolve({ status: res.statusCode ?? 0, socket, headers: res.headers })
    })
    req.on('response', (res) => {
      res.resume()
      resolve({ status: res.statusCode ?? 0, socket: undefined, headers: res.headers })
    })
    req.on('error', reject)
    req.end()
  })
}

const echoOnce = (socket: Socket, text: string): Promise<string> =>
  new Promise((resolve) => {
    socket.once('data', (chunk: Buffer) => {
      resolve(chunk.toString())
    })
    socket.write(text)
  })

describe('the browser proxy', () => {
  it('asks for its per-launch credentials and refuses wrong ones', async () => {
    const up = echoUpstream()
    const p = await proxy({ lookup: fakeDns({ 'example.test': ['93.184.216.34'] }), ...up })
    const missing = await tunnel(p, 'example.test:443', '')
    expect(missing.status).toBe(407)
    expect(String(missing.headers['proxy-authenticate'])).toMatch(/^Basic/)
    expect((await tunnel(p, 'example.test:443', 'Basic d3Jvbmc6d3Jvbmc=')).status).toBe(407)
    expect(up.dialed).toEqual([])
    expect(p.port).toBeGreaterThan(0)
    expect(p.credentials.password).toMatch(/^[0-9a-f]{32,}$/)
  })

  it('tunnels to a public host, connecting to the very address it checked', async () => {
    const up = echoUpstream()
    const lookup = fakeDns({ 'example.test': ['93.184.216.34'] })
    const p = await proxy({ lookup, ...up })
    const opened = await tunnel(p, 'example.test:443')
    expect(opened.status).toBe(200)
    expect(await echoOnce(must(opened.socket), 'hello')).toBe('hello')
    opened.socket?.destroy()
    expect(up.dialed).toEqual([['93.184.216.34', 443]])
    expect(lookup).toHaveBeenCalledTimes(1)
  })

  it('refuses a WebSocket (or anything) to 127.0.0.1, without connecting', async () => {
    const up = echoUpstream()
    const p = await proxy({ lookup: fakeDns({}), ...up })
    expect((await tunnel(p, '127.0.0.1:9222')).status).toBe(403)
    expect((await tunnel(p, '[::1]:80')).status).toBe(403)
    expect((await tunnel(p, 'localhost:3000')).status).toBe(403)
    expect(up.dialed).toEqual([])
    expect(p.takeRefusals()).toEqual([
      '127.0.0.1 was not reached: 127.0.0.1 is a local or private-network address.',
      '::1 was not reached: ::1 is a local or private-network address.',
      'localhost was not reached: localhost is a local or private-network address.',
    ])
    expect(p.takeRefusals()).toEqual([])
  })

  it('refuses a plain-HTTP WebSocket upgrade to the local machine', async () => {
    const up = echoUpstream()
    const p = await proxy({ lookup: fakeDns({}), ...up })
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({
        host: '127.0.0.1',
        port: p.port,
        path: 'http://127.0.0.1:9222/devtools',
        headers: {
          'proxy-authorization': auth(p),
          connection: 'Upgrade',
          upgrade: 'websocket',
        },
      })
      req.on('response', (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      req.on('upgrade', (res, socket) => {
        socket.destroy()
        resolve(res.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
    expect(status).toBe(403)
    expect(up.dialed).toEqual([])
  })

  it('defeats DNS rebinding: each request resolves once and a private answer is refused', async () => {
    const up = echoUpstream()
    const lookup = fakeDns({ 'rebind.test': ['93.184.216.34'] }, { 'rebind.test': ['127.0.0.1'] })
    const p = await proxy({ lookup, ...up })
    const first = await tunnel(p, 'rebind.test:443')
    expect(first.status).toBe(200)
    first.socket?.destroy()
    expect((await tunnel(p, 'rebind.test:443')).status).toBe(403)
    expect(up.dialed).toEqual([['93.184.216.34', 443]])
    expect(lookup).toHaveBeenCalledTimes(2)
  })

  it('refuses a host whose lookup fails, and a malformed target', async () => {
    const up = echoUpstream()
    const p = await proxy({ lookup: fakeDns({}), ...up })
    expect((await tunnel(p, 'gone.test:443')).status).toBe(403)
    expect((await tunnel(p, 'no-port')).status).toBe(400)
    expect((await tunnel(p, 'example.test:99999')).status).toBe(400)
    expect(up.dialed).toEqual([])
  })

  it('lets through only the private hosts the user typed, pinned', async () => {
    const up = echoUpstream()
    const p = await proxy({ lookup: fakeDns({ 'nas.local': ['192.168.1.9'] }), ...up })
    p.allowHosts(['192.168.1.5', 'NAS.local'])
    for (const target of ['192.168.1.5:80', 'nas.local:443']) {
      const opened = await tunnel(p, target)
      expect(opened.status).toBe(200)
      opened.socket?.destroy()
    }
    expect((await tunnel(p, '192.168.1.6:80')).status).toBe(403)
    p.allowHosts([])
    expect((await tunnel(p, '192.168.1.5:80')).status).toBe(403)
    expect(up.dialed).toEqual([
      ['192.168.1.5', 80],
      ['192.168.1.9', 443],
    ])
  })

  it('reports an upstream that cannot be reached as a bad gateway', async () => {
    const p = await proxy({
      lookup: fakeDns({ 'down.test': ['93.184.216.34'] }),
      connect: () => Promise.reject(new Error('ECONNREFUSED')),
    })
    expect((await tunnel(p, 'down.test:443')).status).toBe(502)
  })

  it('forwards plain HTTP to the pinned address without the proxy credentials', async () => {
    let seen: Record<string, string | string[] | undefined> = {}
    const origin = createHttpServer((req, res) => {
      seen = { ...req.headers, url: req.url, method: req.method }
      res.writeHead(201, { 'x-origin': 'yes' })
      res.end('from origin')
    })
    open = [...open, origin]
    await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve))
    const originPort = (origin.address() as { port: number }).port
    const dialed: [string, number][] = []
    const p = await proxy({
      lookup: fakeDns({ 'plain.test': ['93.184.216.34'] }),
      connect: (address, port) => {
        dialed.push([address, port])
        return new Promise((resolve) => {
          const socket = netConnect({ host: '127.0.0.1', port: originPort }, () => {
            resolve(socket)
          })
        })
      },
    })
    const body = await new Promise<{ status: number; text: string; header: unknown }>(
      (resolve, reject) => {
        const req = request({
          host: '127.0.0.1',
          port: p.port,
          method: 'GET',
          path: 'http://plain.test/page?q=1',
          headers: { 'proxy-authorization': auth(p), host: 'plain.test' },
        })
        req.on('response', (res) => {
          let text = ''
          res.on('data', (c: Buffer) => (text += c.toString()))
          res.on('end', () => {
            resolve({ status: res.statusCode ?? 0, text, header: res.headers['x-origin'] })
          })
        })
        req.on('error', reject)
        req.end()
      },
    )
    expect(body).toEqual({ status: 201, text: 'from origin', header: 'yes' })
    expect(dialed).toEqual([['93.184.216.34', 80]])
    expect(seen).toMatchObject({ url: '/page?q=1', method: 'GET', host: 'plain.test' })
    expect(seen['proxy-authorization']).toBeUndefined()
  })

  it('refuses plain HTTP to a private host and requests without credentials', async () => {
    const up = echoUpstream()
    const p = await proxy({ lookup: fakeDns({}), ...up })
    const get = (path: string, headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: p.port, path, headers })
        req.on('response', (res) => {
          res.resume()
          resolve(res.statusCode ?? 0)
        })
        req.on('error', reject)
        req.end()
      })
    expect(await get('http://10.0.0.1/', { 'proxy-authorization': auth(p) })).toBe(403)
    expect(await get('http://10.0.0.1/', {})).toBe(407)
    expect(await get('/relative', { 'proxy-authorization': auth(p) })).toBe(400)
    expect(up.dialed).toEqual([])
  })
})
