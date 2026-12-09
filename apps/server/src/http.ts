import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpError } from './errors.js'

export const MAX_BODY_BYTES = 1_000_000

/** Read the request body as text; more than `limit` bytes is a 413. */
export function readBody(request: IncomingMessage, limit = MAX_BODY_BYTES): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let failed = false
    request.on('data', (chunk: Buffer) => {
      if (failed) return
      size += chunk.length
      if (size > limit) {
        failed = true
        chunks.length = 0
        reject(new HttpError(413, 'too_large', `The request body is over ${String(limit)} bytes.`))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks).toString('utf8'))
    })
    request.on('error', (error) => {
      if (!failed) reject(error)
    })
  })
}

const BODY_METHODS = new Set(['POST', 'PATCH', 'PUT'])

/**
 * A request that carries a body must say it is JSON (415 otherwise). Other types are what a web
 * page can send cross-origin without a preflight, so refusing them closes that door.
 */
export function requireJsonBody(request: IncomingMessage): void {
  if (!BODY_METHODS.has(request.method ?? '')) return
  const length = request.headers['content-length']
  const hasBody =
    request.headers['transfer-encoding'] !== undefined || (length !== undefined && length !== '0')
  if (!hasBody) return
  const type = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()
  if (type !== 'application/json') {
    throw new HttpError(415, 'unsupported_media_type', 'Send the request body as application/json.')
  }
}

/** Parse a JSON body; an empty body is `undefined` so the schema decides. */
export function parseJson(text: string): unknown {
  if (text.trim() === '') return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new HttpError(400, 'bad_request', 'The request body is not valid JSON.')
  }
}

export function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    ...headers,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  response.end(payload)
}

export function sendError(
  response: ServerResponse,
  error: HttpError,
  headers: Readonly<Record<string, string>> = {},
): void {
  sendJson(response, error.status, { error: { code: error.code, message: error.message } }, headers)
}
