/** The slice of JSON Schema the coercer understands. Anything else is left alone. */
interface SchemaNode {
  readonly type?: unknown
  readonly properties?: Readonly<Record<string, unknown>>
  readonly items?: unknown
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asNode = (schema: unknown): SchemaNode => (isRecord(schema) ? schema : {})

function coerceScalar(type: unknown, value: unknown): unknown {
  if ((type === 'integer' || type === 'number') && typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed !== '' && Number.isFinite(Number(trimmed)) ? Number(trimmed) : value
  }
  if (type === 'string' && (typeof value === 'number' || typeof value === 'boolean')) {
    return String(value)
  }
  if (type === 'boolean' && (value === 'true' || value === 'false')) return value === 'true'
  return value
}

function coerceObject(node: SchemaNode, value: Record<string, unknown>): unknown {
  const properties = node.properties ?? {}
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key in properties ? coerceToSchema(properties[key], item) : item,
    ]),
  )
}

/**
 * Fix obvious type slips against a JSON Schema: "5" to 5, 5 to "5", "true" to
 * true, a lone value to a one-item list. Returns a new value and never
 * invents data: a value that does not clearly fit is returned unchanged.
 */
export function coerceToSchema(schema: unknown, value: unknown): unknown {
  const node = asNode(schema)
  if (node.type === 'array') {
    const list: readonly unknown[] = Array.isArray(value) ? value : [value]
    return list.map((item) => coerceToSchema(node.items, item))
  }
  if (node.type === 'object' && isRecord(value)) return coerceObject(node, value)
  return coerceScalar(node.type, value)
}
