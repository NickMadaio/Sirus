import { z } from 'zod'
import { SirusErrorCodeSchema, type SirusErrorCode } from './errors.js'

export const ToolErrorSchema = z.strictObject({
  code: SirusErrorCodeSchema,
  message: z.string().min(1),
})

export type ToolError = Readonly<z.infer<typeof ToolErrorSchema>>

const common = {
  /** Exactly what the model sees. */
  content: z.string(),
  /** True for text from outside (web, files, screen, other tools). It can never approve anything. */
  untrusted: z.boolean(),
  /** Structured result for the harness (sources, artifacts); never shown to the model as-is. */
  data: z.unknown().optional(),
}

/** What one tool run returns, discriminated on `ok`. */
export const ToolResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), ...common }),
  z.strictObject({ ok: z.literal(false), ...common, error: ToolErrorSchema }),
])

interface ToolResultBase<Data> {
  readonly content: string
  readonly untrusted: boolean
  readonly data?: Data
}

/** `ToolResultSchema`'s type, with `data` typed per tool. */
export type ToolResult<Data = unknown> =
  | (ToolResultBase<Data> & { readonly ok: true })
  | (ToolResultBase<Data> & { readonly ok: false; readonly error: ToolError })

export interface ToolOkOptions<Data> {
  readonly untrusted?: boolean
  readonly data?: Data
}

export function toolOk<Data = never>(
  content: string,
  options: ToolOkOptions<Data> = {},
): ToolResult<Data> {
  const base = { ok: true as const, content, untrusted: options.untrusted ?? false }
  return options.data === undefined ? base : { ...base, data: options.data }
}

export interface ToolErrorOptions {
  /** What the model sees; defaults to `Error (<code>): <message>`. */
  readonly content?: string
  readonly untrusted?: boolean
}

export function toolError(
  code: SirusErrorCode,
  message: string,
  options: ToolErrorOptions = {},
): ToolResult<never> {
  return {
    ok: false,
    content: options.content ?? `Error (${code}): ${message}`,
    untrusted: options.untrusted ?? false,
    error: { code, message },
  }
}
