import { randomBytes, timingSafeEqual } from 'node:crypto'
import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { connect as netConnect } from 'node:net'
import type { Duplex } from 'node:stream'
import { bareHost, resolveTarget, type Resolved, type VetDeps } from './proxy-vet.js'

export interface ProxyCredentials {
  readonly username: string
  readonly password: string
}

/** A proxy one browser (or one browsing context) sends every request through. */
export interface NetworkProxy {
  readonly port: number
  /** What the browser answers the proxy's 407 with. New for every proxy. */
  readonly credentials: ProxyCredentials
  /** Private hosts the user typed this turn; only these may reach the local network. */
  allowHosts(hosts: readonly string[]): void
  /** What was refused since the last call, as sentences for the model. */
  takeRefusals(): readonly string[]
  close(): Promise<void>
}

export interface ProxyDeps extends VetDeps {
  /** Open a TCP connection to an address the proxy already checked. Tests pass a fake. */
  readonly connect?: (address: string, port: number) => Promise<Duplex>
}

const CONNECT_TIMEOUT_MS = 15_000
const LOOPBACK: ReadonlySet<string> = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const HOP_HEADERS: ReadonlySet<string> = new Set([
  'proxy-authorization',
  'proxy-connection',
  'connection',
  'keep-alive',
])

const tcpConnect = (address: string, port: number): Promise<Duplex> =>
  new Promise((resolve, reject) => {
    const socket = netConnect({ host: address, port })
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => {
      socket.destroy(new Error('connect timed out'))
    })
    socket.once('connect', () => {
      socket.setTimeout(0)
      resolve(socket)
    })
    socket.once('error', reject)
  })

const STATUS_TEXT: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  403: 'Forbidden',
  407: 'Proxy Authentication Required',
  502: 'Bad Gateway',
}

/** A whole HTTP reply written straight to a raw socket (CONNECT and upgrade have no response object). */
function rawReply(socket: Duplex, status: number): void {
  const extra = status === 407 ? 'Proxy-Authenticate: Basic realm="SIRUS"\r\n' : ''
  socket.end(
    `HTTP/1.1 ${String(status)} ${STATUS_TEXT[status] ?? 'Error'}\r\n${extra}Connection: close\r\nContent-Length: 0\r\n\r\n`,
  )
}

function reply(res: ServerResponse, status: number): void {
  res.writeHead(status, {
    connection: 'close',
    'content-length': '0',
    ...(status === 407 ? { 'proxy-authenticate': 'Basic realm="SIRUS"' } : {}),
  })
  res.end()
}

/** `host:port` (or `[v6]:port`) from a CONNECT line, or undefined when it is not one. */
function connectTarget(target: string | undefined): { host: string; port: number } | undefined {
  const match = /^(\[[0-9a-fA-F:.]+\]|[^:[\]/\s]+):(\d{1,5})$/.exec(target ?? '')
  const host = match?.[1]
  const port = Number(match?.[2])
  if (host === undefined || !Number.isInteger(port) || port < 1 || port > 65_535) return undefined
  return { host, port }
}

/** An absolute `http://` request target, as browsers send to a proxy. */
function absoluteTarget(target: string | undefined): URL | undefined {
  try {
    const url = new URL(target ?? '')
    return url.protocol === 'http:' || url.protocol === 'ws:' ? url : undefined
  } catch {
    return undefined
  }
}

function forwardHeaders(headers: IncomingHttpHeaders): Record<string, string | string[]> {
  return Object.fromEntries(
    Object.entries(headers).filter(
      (entry): entry is [string, string | string[]] =>
        entry[1] !== undefined && !HOP_HEADERS.has(entry[0]),
    ),
  )
}

function rawRequestHead(req: IncomingMessage, url: URL): string {
  const lines: string[] = []
  for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i] ?? ''
    if (!name.toLowerCase().startsWith('proxy-'))
      lines.push(`${name}: ${req.rawHeaders[i + 1] ?? ''}`)
  }
  return `${req.method ?? 'GET'} ${url.pathname}${url.search} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`
}

const splice = (a: Duplex, b: Duplex): void => {
  a.pipe(b)
  b.pipe(a)
  a.on('error', () => b.destroy())
  b.on('error', () => a.destroy())
  a.on('close', () => b.destroy())
  b.on('close', () => a.destroy())
}

/**
 * SIRUS's network gate. Chrome is told to send every request through it (loopback included).
 * It accepts connections only from this machine and only with the credentials made for this
 * launch, resolves each host ITSELF, refuses the local and private network unless the user typed
 * the host, and connects to the exact address it checked. WebSockets arrive as CONNECT (or an
 * HTTP upgrade) and are judged the same way.
 */
export async function startProxy(deps: ProxyDeps): Promise<NetworkProxy> {
  const connect = deps.connect ?? tcpConnect
  const credentials: ProxyCredentials = {
    username: 'sirus',
    password: randomBytes(24).toString('hex'),
  }
  const expected = Buffer.from(
    `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`).toString('base64')}`,
  )
  let allowed: ReadonlySet<string> = new Set()
  let refusals: readonly string[] = []
  /** Tunnels leave the HTTP server's bookkeeping, so they are tracked here for `close`. */
  let tunnels: ReadonlySet<Duplex> = new Set()

  const track = (socket: Duplex, upstream: Duplex): void => {
    tunnels = new Set([...tunnels, socket, upstream])
    socket.on('close', () => {
      tunnels = new Set([...tunnels].filter((t) => t !== socket && t !== upstream))
    })
    splice(socket, upstream)
  }

  const authorized = (req: IncomingMessage): boolean => {
    if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) return false
    const given = Buffer.from(req.headers['proxy-authorization'] ?? '')
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  const vet = async (host: string): Promise<Resolved> => {
    const resolved = await resolveTarget(host, allowed, deps)
    if (!resolved.ok) {
      const line = `${bareHost(host)} was not reached: ${resolved.reason}.`
      if (!refusals.includes(line)) refusals = [...refusals, line]
    }
    return resolved
  }

  /** Check the caller, vet the host and connect. On any failure `fail` answers, and undefined returns. */
  async function upstreamFor(
    req: IncomingMessage,
    target: { readonly host: string; readonly port: number } | undefined,
    fail: (status: number) => void,
  ): Promise<Duplex | undefined> {
    if (!authorized(req)) {
      fail(407)
      return undefined
    }
    if (target === undefined) {
      fail(400)
      return undefined
    }
    const resolved = await vet(target.host)
    if (!resolved.ok) {
      fail(403)
      return undefined
    }
    const upstream = await connect(resolved.address, target.port).catch(() => undefined)
    if (upstream === undefined) fail(502)
    return upstream
  }

  const httpTarget = (url: URL | undefined) =>
    url === undefined ? undefined : { host: url.hostname, port: Number(url.port || 80) }

  async function onConnect(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    socket.on('error', () => undefined)
    const upstream = await upstreamFor(req, connectTarget(req.url), (status) => {
      rawReply(socket, status)
    })
    if (upstream === undefined) return
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head.length > 0) upstream.write(head)
    track(socket, upstream)
  }

  async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    socket.on('error', () => undefined)
    const url = absoluteTarget(req.url)
    const upstream = await upstreamFor(req, httpTarget(url), (status) => {
      rawReply(socket, status)
    })
    if (upstream === undefined || url === undefined) return
    upstream.write(rawRequestHead(req, url))
    if (head.length > 0) upstream.write(head)
    track(socket, upstream)
  }

  async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = absoluteTarget(req.url)
    const plain = url?.protocol === 'http:' ? url : undefined
    const upstream = await upstreamFor(req, httpTarget(plain), (status) => {
      reply(res, status)
    })
    if (upstream === undefined || plain === undefined) return
    const out = httpRequest({
      method: req.method ?? 'GET',
      path: `${plain.pathname}${plain.search}`,
      headers: { ...forwardHeaders(req.headers), connection: 'close' },
      createConnection: () => upstream,
    })
    out.on('response', (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, forwardHeaders(answer.headers))
      answer.pipe(res)
    })
    out.on('error', () => {
      if (res.headersSent) res.destroy()
      else reply(res, 502)
    })
    req.pipe(out)
  }

  const server = createServer((req, res) => {
    void onRequest(req, res)
  })
  server.on('connect', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void onConnect(req, socket, head)
  })
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void onUpgrade(req, socket, head)
  })
  server.on('clientError', (_error, socket) => {
    socket.destroy()
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      resolve()
    })
  })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0

  return {
    port,
    credentials,
    allowHosts(hosts) {
      allowed = new Set(hosts.map(bareHost))
    },
    takeRefusals() {
      const taken = refusals
      refusals = []
      return taken
    },
    close() {
      for (const tunnel of tunnels) tunnel.destroy()
      server.closeAllConnections()
      return new Promise((resolve) => {
        server.close(() => {
          resolve()
        })
      })
    },
  }
}
