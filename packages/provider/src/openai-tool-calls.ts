import { type IdGen, SirusError, type ToolCall } from '@sirus/contracts'
import { normalizeToolCall } from './ids.js'

/** One tool call being assembled from streamed fragments. */
export interface PartialToolCall {
  readonly id: string | undefined
  readonly name: string
  readonly args: string
}

export interface ToolCallDeltaInput {
  readonly index?: number | undefined
  readonly id?: string | null | undefined
  readonly function?:
    | { readonly name?: string | null | undefined; readonly arguments?: string | null | undefined }
    | undefined
}

export type PartialToolCalls = ReadonlyMap<number, PartialToolCall>

/** Fold fragments into the partial calls by `index` (a missing index means the next new call). */
export function accumulateToolCalls(
  state: PartialToolCalls,
  deltas: readonly ToolCallDeltaInput[],
): PartialToolCalls {
  return deltas.reduce<PartialToolCalls>((current, delta) => {
    const index = delta.index ?? (delta.id ? current.size : Math.max(current.size - 1, 0))
    const previous = current.get(index)
    return new Map(current).set(index, {
      id: delta.id ?? previous?.id,
      name: (previous?.name ?? '') + (delta.function?.name ?? ''),
      args: (previous?.args ?? '') + (delta.function?.arguments ?? ''),
    })
  }, state)
}

function parseArguments(call: PartialToolCall): Readonly<Record<string, unknown>> {
  const raw = call.args.trim() === '' ? '{}' : call.args
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch (cause) {
    throw new SirusError(
      'invalid_tool_call',
      `Tool call ${call.name} has arguments that are not valid JSON`,
      {
        cause,
        details: { name: call.name, raw: call.args },
      },
    )
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SirusError(
      'invalid_tool_call',
      `Tool call ${call.name} arguments are not a JSON object`,
      {
        details: { name: call.name, raw: call.args },
      },
    )
  }
  return value as Readonly<Record<string, unknown>>
}

/** Turn the accumulated fragments into complete calls, in index order. */
export function completeToolCalls(state: PartialToolCalls, ids: IdGen): readonly ToolCall[] {
  return [...state.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, call]) =>
      normalizeToolCall({ id: call.id, name: call.name, arguments: parseArguments(call) }, ids),
    )
}
