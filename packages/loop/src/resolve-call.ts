import type { ToolDefinition, ToolRegistry } from '@sirus/contracts'
import { coerceToSchema } from './coerce.js'
import { exampleFor } from './example-args.js'
import { matchToolName } from './match-tool-name.js'
import { findPlaceholder } from './placeholder.js'
import type { RawCall } from './raw-call.js'

/** A call that matched a tool and passed its input schema. */
export interface ResolvedCall {
  readonly id: string
  readonly tool: ToolDefinition
  readonly name: string
  /** What the tool's `inputSchema` produced; this is what the tool runs with. */
  readonly input: unknown
  /** The arguments as the model sent them, after repair; used for the identical-call guard. */
  readonly arguments: Readonly<Record<string, unknown>>
  readonly repairs: readonly string[]
}

export type CallResolution =
  | { readonly ok: true; readonly call: ResolvedCall }
  | { readonly ok: false; readonly name: string; readonly message: string }

function describeIssues(tool: ToolDefinition, args: unknown): string | undefined {
  const parsed = tool.inputSchema.safeParse(args)
  if (parsed.success) return undefined
  const issues = parsed.error.issues.map((issue) => {
    const where = issue.path.length > 0 ? issue.path.map(String).join('.') : 'arguments'
    return `${where}: ${issue.message}`
  })
  return issues.join('; ')
}

function invalid(tool: ToolDefinition, issues: string): CallResolution {
  const example = JSON.stringify(exampleFor(tool.spec.parameters))
  const message = `Invalid arguments for ${tool.spec.name}: ${issues}. Example arguments: ${example}. Send the call again with corrected arguments, using only values you were given; ask the user for any you do not have.`
  return { ok: false, name: tool.spec.name, message }
}

/**
 * Match the name (fuzzily if needed), validate the arguments with the tool's
 * input schema, and where that fails try to coerce obvious type slips first.
 * Pure: the id is supplied by the caller.
 */
export function resolveCall(raw: RawCall, id: string, registry: ToolRegistry): CallResolution {
  const offered = registry.list().map((tool) => tool.spec.name)
  const match = matchToolName(raw.name, offered)
  const tool = match === undefined ? undefined : registry.get(match.name)
  if (match === undefined || tool === undefined) {
    const message = `Unknown tool "${raw.name}". Available tools: ${offered.join(', ') || 'none'}.`
    return { ok: false, name: raw.name, message }
  }
  const placeholder = findPlaceholder(raw.arguments)
  if (placeholder !== undefined) {
    return invalid(tool, `${placeholder} is a placeholder, not a real value`)
  }
  const repairs = match.repaired ? ['fuzzy-name'] : []
  const direct = tool.inputSchema.safeParse(raw.arguments)
  if (direct.success) {
    return {
      ok: true,
      call: {
        id,
        tool,
        name: tool.spec.name,
        input: direct.data,
        arguments: raw.arguments,
        repairs,
      },
    }
  }
  const coerced = coerceToSchema(tool.spec.parameters, raw.arguments)
  const retry = tool.inputSchema.safeParse(coerced)
  if (!retry.success) return invalid(tool, describeIssues(tool, raw.arguments) ?? 'bad arguments')
  const fixed = coerced as Record<string, unknown>
  return {
    ok: true,
    call: {
      id,
      tool,
      name: tool.spec.name,
      input: retry.data,
      arguments: fixed,
      repairs: [...repairs, 'coerce'],
    },
  }
}
