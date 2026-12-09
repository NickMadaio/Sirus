import { z } from 'zod'
import { parseContract } from './parse.js'
import type { PermissionTier, SideEffects } from './permission.js'
import type { TraceSink } from './trace.js'
import type { ToolResult } from './tool-result.js'
import { ToolSpecSchema, type ToolSpec } from './tool-spec.js'

/** What a running tool gets from the loop. */
export interface ToolContext {
  /** Aborted when the turn is cancelled or the tool times out. */
  readonly signal: AbortSignal
  readonly turnId: string
  readonly callId: string
  /** The working folder; relative paths resolve against it. */
  readonly cwd: string
  readonly trace: TraceSink
}

/**
 * A tool the loop can offer and run. The loop validates the model's arguments
 * with `inputSchema`, sends the call through the policy gate, then calls `run`.
 * `run` reports failures as `ok: false` results; it throws only for bugs.
 */
export interface ToolDefinition<Input = unknown, Output = unknown> {
  readonly spec: ToolSpec
  readonly inputSchema: z.ZodType<Input>
  readonly tier: PermissionTier
  readonly sideEffects: SideEffects
  /** Per-tool timeout; the loop applies its default when absent. */
  readonly timeoutMs?: number
  run(input: Input, ctx: ToolContext): Promise<ToolResult<Output>>
}

export interface DefineToolOptions<Input, Output> {
  readonly name: string
  readonly description: string
  readonly inputSchema: z.ZodType<Input>
  readonly tier: PermissionTier
  readonly sideEffects: SideEffects
  readonly timeoutMs?: number
  run(input: Input, ctx: ToolContext): Promise<ToolResult<Output>>
}

/** The input schema as JSON Schema, without the `$schema` dialect line runtimes don't need. */
function parametersFor(inputSchema: z.ZodType): Record<string, unknown> {
  const schema = z.toJSONSchema(inputSchema, { io: 'input' })
  return Object.fromEntries(Object.entries(schema).filter(([key]) => key !== '$schema'))
}

/**
 * Build a tool whose `spec.parameters` is generated from `inputSchema`, so
 * the schema the model sees can never drift from the one the loop enforces.
 */
export function defineTool<Input, Output = never>(
  options: DefineToolOptions<Input, Output>,
): ToolDefinition<Input, Output> {
  const { name, description, inputSchema, timeoutMs, ...rest } = options
  const candidate = { name, description, parameters: parametersFor(inputSchema) }
  const spec = parseContract(ToolSpecSchema, candidate, `spec for tool "${name}"`)
  const timeout = timeoutMs === undefined ? {} : { timeoutMs }
  return Object.freeze({ ...rest, ...timeout, spec, inputSchema })
}
