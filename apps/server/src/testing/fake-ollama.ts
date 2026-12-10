/** A fake Ollama over real HTTP on a loopback port. Tests only; nothing real is contacted. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface FakeModel {
  readonly name: string
  readonly sizeBytes: number
  /** The architecture `/api/show` reports; a typical 8B shape when left out. */
  readonly arch?: {
    readonly layers: number
    readonly heads: number
    readonly kvHeads: number
    readonly embedding: number
  }
}

export interface FakeLoaded {
  readonly name: string
  readonly sizeBytes: number
  readonly contextLength: number
}

export interface FakeRequest {
  readonly method: string
  readonly path: string
  readonly body: Record<string, unknown>
}

export interface FakeOllama {
  readonly url: string
  /** Every request, in order. */
  requests(): readonly FakeRequest[]
  /** What `/api/ps` reports now. */
  loaded(): readonly FakeLoaded[]
  close(): Promise<void>
}

export interface FakeOllamaOptions {
  readonly models: readonly FakeModel[]
  /** Already resident, as if another app loaded them. */
  readonly loaded?: readonly FakeLoaded[]
  readonly reply?: string
}

const DIGEST = 'sha256-fake'

function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf8')
    })
    request.on('end', () => {
      try {
        const parsed: unknown = raw === '' ? {} : JSON.parse(raw)
        resolve(typeof parsed === 'object' && parsed !== null ? (parsed as never) : {})
      } catch {
        resolve({})
      }
    })
  })
}

const DEFAULT_ARCH = { layers: 32, heads: 32, kvHeads: 8, embedding: 4096 }

function showBody(model: FakeModel) {
  const arch = model.arch ?? DEFAULT_ARCH
  const info = {
    'general.architecture': 'llama',
    'llama.context_length': 131072,
    'llama.block_count': arch.layers,
    'llama.attention.head_count': arch.heads,
    'llama.attention.head_count_kv': arch.kvHeads,
    'llama.embedding_length': arch.embedding,
  }
  return {
    details: { family: 'llama', parameter_size: '3B', quantization_level: 'Q4_K_M' },
    model_info: info,
    capabilities: ['completion', 'tools'],
  }
}

export async function startFakeOllama(options: FakeOllamaOptions): Promise<FakeOllama> {
  let seen: readonly FakeRequest[] = []
  let resident: readonly FakeLoaded[] = options.loaded ?? []
  const find = (name: unknown) => options.models.find((model) => model.name === name)

  const send = (response: ServerResponse, body: unknown): void => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify(body))
  }
  const touch = (body: Record<string, unknown>): void => {
    const model = find(body.model)
    if (model === undefined) return
    const opts = (body.options ?? {}) as { num_ctx?: number }
    const rest = resident.filter((entry) => entry.name !== model.name)
    resident = [
      ...rest,
      { name: model.name, sizeBytes: model.sizeBytes, contextLength: opts.num_ctx ?? 4096 },
    ]
  }
  const generate = (body: Record<string, unknown>): void => {
    if (body.keep_alive === 0) resident = resident.filter((entry) => entry.name !== body.model)
    else touch(body)
  }
  const chat = (response: ServerResponse, body: Record<string, unknown>): void => {
    touch(body)
    response.writeHead(200, { 'content-type': 'application/x-ndjson' })
    response.write(
      JSON.stringify({ message: { role: 'assistant', content: options.reply ?? 'hello' } }) + '\n',
    )
    response.end(JSON.stringify({ done: true, done_reason: 'stop', eval_count: 2 }) + '\n')
  }

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const path = request.url ?? ''
    const body = request.method === 'POST' ? await readJson(request) : {}
    seen = [...seen, { method: request.method ?? 'GET', path, body }]
    if (path === '/api/tags') {
      send(response, {
        models: options.models.map((model) => ({
          name: model.name,
          digest: `${DIGEST}-${model.name}`,
          size: model.sizeBytes,
          details: { family: 'llama', parameter_size: '3B', quantization_level: 'Q4_K_M' },
        })),
      })
    } else if (path === '/api/ps') {
      send(response, {
        models: resident.map((entry) => ({
          name: entry.name,
          digest: `${DIGEST}-${entry.name}`,
          size: entry.sizeBytes,
          size_vram: entry.sizeBytes,
          context_length: entry.contextLength,
          expires_at: '2999-01-01T00:00:00Z',
        })),
      })
    } else if (path === '/api/show') {
      const model = find(body.model)
      if (model === undefined) {
        response.writeHead(404)
        response.end(JSON.stringify({ error: 'model not found' }))
      } else send(response, showBody(model))
    } else if (path === '/api/generate') {
      generate(body)
      send(response, { done: true })
    } else if (path === '/api/chat') {
      chat(response, body)
    } else {
      response.writeHead(404)
      response.end('{}')
    }
  }

  const server: Server = createServer((request, response) => {
    void handle(request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${String(port)}`,
    requests: () => seen,
    loaded: () => resident,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => {
          resolve()
        })
      }),
  }
}
