import { findJsonObjects, parseLenient, type LenientParse } from './json-repair.js'
import { matchToolName } from './match-tool-name.js'

/** A tool call as the model wrote it, before name matching and validation. */
export interface RawCall {
  /** Set by the provider in native mode; the loop assigns one otherwise. */
  readonly id?: string
  readonly name: string
  readonly arguments: Readonly<Record<string, unknown>>
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Read one field by a runtime key (index-signature access without dot notation). */
export const field = (source: Record<string, unknown>, key: string): unknown => source[key]

const NAME_KEYS = ['name', 'tool', 'tool_name'] as const
const ARGUMENT_KEYS = ['arguments', 'args', 'parameters', 'input'] as const

function firstString(source: Record<string, unknown>, keys: readonly string[]): string | undefined {
  const key = keys.find((candidate) => typeof source[candidate] === 'string')
  return key === undefined ? undefined : (source[key] as string)
}

function argumentsOf(source: Record<string, unknown>): LenientParse {
  const key = ARGUMENT_KEYS.find((candidate) => candidate in source)
  const raw = key === undefined ? undefined : source[key]
  if (typeof raw === 'string') {
    const parsed = parseLenient(raw)
    return isRecord(parsed?.value)
      ? { value: parsed.value, repairs: ['string-arguments', ...parsed.repairs] }
      : { value: {}, repairs: [] }
  }
  return { value: isRecord(raw) ? raw : {}, repairs: [] }
}

/** Read `{name, arguments}` (or the common variants) from a parsed JSON value. */
export function rawCallFromValue(value: unknown): { call: RawCall; repairs: string[] } | undefined {
  if (!isRecord(value)) return undefined
  const inner = isRecord(field(value, 'function'))
    ? (field(value, 'function') as Record<string, unknown>)
    : value
  const name = firstString(inner, NAME_KEYS)
  if (name === undefined) return undefined
  const args = argumentsOf(inner)
  const call = { name, arguments: args.value as Record<string, unknown> }
  return { call, repairs: [...args.repairs] }
}

function hasArgumentKey(value: Record<string, unknown>): boolean {
  return ARGUMENT_KEYS.some((key) => key in value)
}

/** Does this object carry an arguments field, as a call (not just any object with a name) does? */
function hasArguments(value: unknown): boolean {
  if (!isRecord(value)) return false
  const inner = field(value, 'function')
  return hasArgumentKey(value) || (isRecord(inner) && hasArgumentKey(inner))
}

/**
 * Find tool calls written into free text (a fenced block, `<tool_call>` tags
 * or bare JSON). Only objects that name an offered tool, or one within fuzzy
 * reach of it, and carry arguments count, so ordinary JSON in an answer is
 * not mistaken for a call.
 */
export function extractRawCalls(
  text: string,
  offered: readonly string[],
): { calls: readonly RawCall[]; repairs: readonly string[] } {
  const found = findJsonObjects(text).flatMap((source) => {
    const parsed = parseLenient(source)
    if (parsed === undefined || !hasArguments(parsed.value)) return []
    const read = rawCallFromValue(parsed.value)
    const known = read !== undefined && matchToolName(read.call.name, offered) !== undefined
    return read && known ? [{ ...read, repairs: [...parsed.repairs, ...read.repairs] }] : []
  })
  return {
    calls: found.map((entry) => entry.call),
    repairs: [...new Set(found.flatMap((entry) => entry.repairs))],
  }
}
