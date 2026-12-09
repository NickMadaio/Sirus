import { z } from 'zod'
import type { Contract } from './primitives.js'

/** Every failure SIRUS reports, as a closed vocabulary. */
export const SIRUS_ERROR_CODES = [
  'provider_unreachable',
  'model_not_found',
  'memory_insufficient',
  'timeout',
  'cancelled',
  'invalid_tool_call',
  'tool_failed',
  'step_cap',
  'loop_detected',
  'context_overflow',
  'policy_denied',
  'validation',
  'unsupported',
  'internal',
] as const

export const SirusErrorCodeSchema = z.enum(SIRUS_ERROR_CODES)

export type SirusErrorCode = z.infer<typeof SirusErrorCodeSchema>

/** Codes worth retrying by default: the failure is likely transient. */
const RETRYABLE_BY_DEFAULT: ReadonlySet<SirusErrorCode> = new Set([
  'provider_unreachable',
  'timeout',
])

/** The serialisable form of a SirusError, safe to send across a process boundary. */
export const SirusErrorDataSchema = z.strictObject({
  code: SirusErrorCodeSchema,
  message: z.string(),
  retryable: z.boolean(),
  details: z.record(z.string(), z.unknown()).optional(),
})

export type SirusErrorData = Contract<typeof SirusErrorDataSchema>

export interface SirusErrorOptions {
  readonly cause?: unknown
  readonly retryable?: boolean
  readonly details?: Readonly<Record<string, unknown>>
}

/** The one error type SIRUS packages throw. `code` drives handling, never `message`. */
export class SirusError extends Error {
  readonly code: SirusErrorCode
  readonly retryable: boolean
  readonly details: Readonly<Record<string, unknown>> | undefined

  constructor(code: SirusErrorCode, message: string, options: SirusErrorOptions = {}) {
    super(message, { cause: options.cause })
    this.name = 'SirusError'
    this.code = code
    this.retryable = options.retryable ?? RETRYABLE_BY_DEFAULT.has(code)
    this.details = options.details
  }

  toData(): SirusErrorData {
    const base = { code: this.code, message: this.message, retryable: this.retryable }
    return this.details === undefined ? base : { ...base, details: this.details }
  }
}

export function isSirusError(value: unknown): value is SirusError {
  return value instanceof SirusError
}

function isAbortError(value: unknown): boolean {
  return value instanceof Error && value.name === 'AbortError'
}

/** Normalise anything thrown into a SirusError, keeping the original as `cause`. */
export function toSirusError(value: unknown, fallback: SirusErrorCode = 'internal'): SirusError {
  if (isSirusError(value)) return value
  if (isAbortError(value)) return new SirusError('cancelled', 'Cancelled', { cause: value })
  const message = value instanceof Error ? value.message : String(value)
  return new SirusError(fallback, message, { cause: value })
}
