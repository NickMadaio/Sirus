import { z } from 'zod'
import { parseContract } from './parse.js'
import type { PermissionTier, PolicyDecision, SideEffects } from './permission.js'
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
  /**
   * Stops the tool's timeout clock while it waits on the user (an approval card). Returns the
   * function that starts it again; waits may nest, and resuming twice does no harm. Absent when
   * the tool is run outside the loop.
   */
  readonly pauseTimeout?: () => () => void
  /**
   * For a call that carried several items on its approval card (for example the paths of
   * `delete_paths`): the items the user approved, as the strings the tool itself listed in its
   * `approvalItems`, never the card's item ids. Absent when the call was not split into items,
   * so a tool that sees it acts on exactly these and nothing else.
   */
  readonly approvedItems?: readonly string[]
  /** What the policy gate (or the tool's own tier) decided for this call, and why. Set by the loop. */
  readonly policy?: {
    readonly decision: PolicyDecision['action']
    readonly reasons: readonly string[]
  }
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
  /**
   * Ask the user first once the turn has read untrusted output (a page, a document), even when
   * the gate would run the call. A block still blocks.
   */
  readonly asksAfterUntrusted?: boolean
  /**
   * The separate things one call acts on, when each can be approved on its own (for example the
   * paths of `delete_paths`). With two or more, the approval card lists one item per entry, in
   * order; the card's item ids are index-based (`<callId>#<index>`) and the tool receives the
   * approved entries themselves as `ctx.approvedItems`.
   */
  approvalItems?(input: Input): readonly string[]
  /**
   * A unified diff of what this call would change, shown on its approval card. Never throws on
   * bad data. The loop gives it a few seconds and the turn's `signal`; a late or failed preview
   * leaves the card without a diff, marked "Preview unavailable".
   */
  preview?(input: Input, signal?: AbortSignal): Promise<string | undefined>
  run(input: Input, ctx: ToolContext): Promise<ToolResult<Output>>
}

export interface DefineToolOptions<Input, Output> {
  readonly name: string
  readonly description: string
  readonly inputSchema: z.ZodType<Input>
  readonly tier: PermissionTier
  readonly sideEffects: SideEffects
  readonly timeoutMs?: number
  readonly asksAfterUntrusted?: boolean
  approvalItems?(input: Input): readonly string[]
  preview?(input: Input, signal?: AbortSignal): Promise<string | undefined>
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
