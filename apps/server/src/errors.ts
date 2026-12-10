import { SirusError, type SirusErrorCode } from '@sirus/contracts'
import { LoadRefusedError, WontFitError } from '@sirus/runtime'
import { ZodError } from 'zod'

/** A failure the HTTP layer reports as `{ error: { code, message } }`. */
export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

const STATUS_BY_CODE: Readonly<Record<SirusErrorCode, number>> = {
  provider_unreachable: 503,
  model_not_found: 404,
  memory_insufficient: 409,
  timeout: 504,
  cancelled: 409,
  invalid_tool_call: 422,
  tool_failed: 500,
  step_cap: 409,
  loop_detected: 409,
  context_overflow: 422,
  policy_denied: 403,
  validation: 422,
  unsupported: 501,
  internal: 500,
}

const NOT_FOUND = /^No (session|project|running turn)\b/
const NOT_WAITING = /\bnot waiting\b|^Nothing to confirm/

function fromValidation(error: SirusError): HttpError {
  const details = error.details as { conflict?: unknown; needsConfirm?: unknown } | undefined
  if (details?.needsConfirm === true) return new HttpError(409, 'needs_confirm', error.message)
  if (details?.conflict === true) return new HttpError(409, 'conflict', error.message)
  if (NOT_FOUND.test(error.message)) return new HttpError(404, 'not_found', error.message)
  if (NOT_WAITING.test(error.message)) return new HttpError(409, 'conflict', error.message)
  return new HttpError(422, 'validation', error.message)
}

/** `path: message` for each Zod issue, so a client can find the field. */
export function describeZodError(error: ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.map(String).join('.')
      return path === '' ? issue.message : `${path}: ${issue.message}`
    })
    .join('; ')
}

/** Map anything thrown by a handler to a status, a code and a message safe to send. */
export function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error
  if (error instanceof ZodError) return new HttpError(400, 'bad_request', describeZodError(error))
  if (error instanceof WontFitError) return new HttpError(409, 'wont_fit', error.message)
  if (error instanceof LoadRefusedError) return new HttpError(409, 'load_refused', error.message)
  if (error instanceof SirusError) {
    if (error.code === 'validation') return fromValidation(error)
    return new HttpError(STATUS_BY_CODE[error.code], error.code, error.message)
  }
  return new HttpError(500, 'internal', 'Something went wrong inside the SIRUS core.')
}
