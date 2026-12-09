import { SirusError } from '@sirus/contracts'
import { mapHttpStatus } from './http.js'

/** Map an Ollama error message (HTTP body or mid-stream line) to a SirusError by what it says. */
export function mapOllamaMessage(message: string, status?: number): SirusError {
  const lower = message.toLowerCase()
  const details = status === undefined ? { message } : { message, status }
  if (lower.includes('not found')) return new SirusError('model_not_found', message, { details })
  if (/more system memory|requires more|out of memory|insufficient memory/.test(lower)) {
    return new SirusError('memory_insufficient', message, { details })
  }
  if (/context (length|window)|exceeds the context|prompt too long/.test(lower)) {
    return new SirusError('context_overflow', message, { details })
  }
  return new SirusError('internal', message, { details })
}

function errorText(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body)
    const error = (parsed as { error?: unknown } | null)?.error
    if (typeof error === 'string') return error
  } catch {
    // not JSON: fall through to the raw text
  }
  return body
}

/** Map a non-2xx Ollama response. Its body is `{"error": "..."}`. */
export function mapOllamaStatus(status: number, body: string): SirusError {
  const text = errorText(body)
  if (status === 404 || status === 400 || status === 500) {
    const mapped = mapOllamaMessage(text, status)
    if (mapped.code !== 'internal') return mapped
  }
  return mapHttpStatus(status, text)
}
