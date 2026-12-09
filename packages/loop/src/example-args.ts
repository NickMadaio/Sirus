import { field } from './raw-call.js'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const SCALARS: Readonly<Record<string, unknown>> = {
  string: 'text',
  integer: 1,
  number: 1.5,
  boolean: true,
}

/** A made-up value that fits the schema, shown to the model after a bad call. */
export function exampleFor(schema: unknown): unknown {
  if (!isRecord(schema)) return null
  const choices = field(schema, 'enum')
  if (Array.isArray(choices) && choices.length > 0) return choices[0] as unknown
  const type = field(schema, 'type')
  if (type === 'array') return [exampleFor(field(schema, 'items') ?? { type: 'string' })]
  if (type === 'object') {
    const declared = field(schema, 'properties')
    const properties = isRecord(declared) ? declared : {}
    return Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, exampleFor(v)]))
  }
  return typeof type === 'string' ? (SCALARS[type] ?? null) : null
}
