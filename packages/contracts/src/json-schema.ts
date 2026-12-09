import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { TurnEventSchema } from './turn-event.js'
import { TurnStateSchema } from './turn-state.js'

export type JsonSchema = Record<string, unknown>

/** Every contract that is published as JSON Schema, keyed by contract name. */
const CONTRACTS = {
  TurnEvent: TurnEventSchema,
  TurnState: TurnStateSchema,
} as const

/** Convert each Zod contract to a JSON Schema (draft 2020-12). */
export function buildJsonSchemas(): Readonly<Record<keyof typeof CONTRACTS, JsonSchema>> {
  return {
    TurnEvent: z.toJSONSchema(CONTRACTS.TurnEvent),
    TurnState: z.toJSONSchema(CONTRACTS.TurnState),
  }
}

export function serializeSchema(schema: JsonSchema): string {
  return `${JSON.stringify(schema, null, 2)}\n`
}

/** `TurnEvent` becomes `turn-event.schema.json`. */
export function schemaFileName(contractName: string): string {
  const kebab = contractName.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
  return `${kebab}.schema.json`
}

/** Write every schema into `dir`, returning the file names written. */
export async function writeJsonSchemas(dir: string): Promise<readonly string[]> {
  try {
    await mkdir(dir, { recursive: true })
    const entries = Object.entries(buildJsonSchemas())
    const names = entries.map(([name]) => schemaFileName(name))
    await Promise.all(
      entries.map(([name, schema]) =>
        writeFile(join(dir, schemaFileName(name)), serializeSchema(schema)),
      ),
    )
    return names
  } catch (error) {
    const reason = String(error)
    throw new Error(`Failed to write JSON Schemas to ${dir}: ${reason}`, { cause: error })
  }
}
