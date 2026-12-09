import type { JsonSchemaObject } from '@sirus/contracts'
import { z } from 'zod'

const PropSchema = z.looseObject({
  type: z.string().optional(),
  enum: z.array(z.unknown()).optional(),
  items: z.looseObject({ type: z.string().optional() }).optional(),
})

const ObjectShapeSchema = z.looseObject({
  properties: z.record(z.string(), PropSchema).default({}),
  required: z.array(z.string()).default([]),
})

type Prop = z.output<typeof PropSchema>

function typeMatches(type: string | undefined, value: unknown): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'array':
      return Array.isArray(value)
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value)
    default:
      return true
  }
}

function checkProp(field: string, prop: Prop, value: unknown): readonly string[] {
  if (!typeMatches(prop.type, value)) return [`${field} must be ${prop.type ?? 'valid'}`]
  if (prop.enum && !prop.enum.includes(value)) return [`${field} must be one of the listed values`]
  const itemType = prop.items?.type
  if (Array.isArray(value) && value.some((item) => !typeMatches(itemType, item))) {
    return [`${field} items must be ${itemType ?? 'valid'}`]
  }
  return []
}

/**
 * Strict check of tool arguments against a flat tool schema: required fields,
 * exact types (no coercion), enum values and array item types. Returns the
 * problems found; empty means valid.
 */
export function validateArgs(
  schema: JsonSchemaObject,
  args: Readonly<Record<string, unknown>>,
): readonly string[] {
  const shape = ObjectShapeSchema.parse(schema)
  const missing = shape.required.filter((field) => !(field in args)).map((f) => `${f} is missing`)
  const wrong = Object.entries(args).flatMap(([field, value]) => {
    const prop = shape.properties[field]
    return prop ? checkProp(field, prop, value) : []
  })
  return [...missing, ...wrong]
}
