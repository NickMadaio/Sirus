import { z } from 'zod'

/**
 * Recursively readonly view of a contract type. Every exported contract type
 * is wrapped in this, so consumers cannot mutate parsed data in place.
 */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer Item)[]
    ? readonly DeepReadonly<Item>[]
    : T extends object
      ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
      : T

/** The readonly output type of a Zod contract. */
export type Contract<Schema extends z.ZodType> = DeepReadonly<z.output<Schema>>

/** An opaque identifier: 1-128 characters, no whitespace. */
export const IdSchema = z.string().min(1).max(128).regex(/^\S+$/, 'must not contain whitespace')

/** ISO 8601 timestamp in UTC (`Z` suffix). */
export const IsoTimestampSchema = z.iso.datetime()

/** Any JSON object. Values are checked by the schema that owns them. */
export const JsonObjectSchema = z.record(z.string(), z.unknown())

export type JsonObject = Contract<typeof JsonObjectSchema>

/**
 * A JSON Schema whose root is an object, as tool parameters and constrained
 * output formats require. Other keywords pass through untouched.
 */
export const JsonSchemaObjectSchema = z.looseObject({ type: z.literal('object') })

export type JsonSchemaObject = Contract<typeof JsonSchemaObjectSchema>

/** True when no value appears twice. */
export function hasUniqueValues(values: readonly string[]): boolean {
  return new Set(values).size === values.length
}
