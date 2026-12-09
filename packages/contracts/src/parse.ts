import { z } from 'zod'
import { SirusError } from './errors.js'

/**
 * Parse `value` against a contract, or throw a `validation` SirusError whose
 * message names the contract and every bad field (models get this text back).
 */
export function parseContract<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  what: string,
): z.output<Schema> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const issues = result.error.issues.map(({ path, message, code }) => ({ path, message, code }))
  return failValidation(what, z.prettifyError(result.error), issues)
}

function failValidation(what: string, pretty: string, issues: readonly unknown[]): never {
  throw new SirusError('validation', `Invalid ${what}:\n${pretty}`, { details: { issues } })
}
