import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildJsonSchemas,
  schemaFileName,
  serializeSchema,
  writeJsonSchemas,
} from './json-schema.js'

const committedDir = new URL('../schema/', import.meta.url)

describe('buildJsonSchemas', () => {
  const schemas = buildJsonSchemas()

  it('emits one schema per contract', () => {
    expect(Object.keys(schemas)).toEqual(['TurnEvent', 'TurnState'])
  })

  it('describes TurnState as a string enum', () => {
    expect(schemas.TurnState).toMatchObject({
      type: 'string',
      enum: [
        'working',
        'waiting_input',
        'waiting_approval',
        'paused',
        'done',
        'failed',
        'cancelled',
      ],
    })
  })

  it('describes TurnEvent as a closed object with required fields', () => {
    expect(schemas.TurnEvent).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['turnId', 'seq', 'ts', 'type'],
    })
  })

  it('declares the JSON Schema draft', () => {
    for (const schema of Object.values(schemas)) {
      expect(schema.$schema).toMatch(/json-schema\.org/)
    }
  })

  it('does not mutate between calls', () => {
    expect(buildJsonSchemas()).toEqual(schemas)
  })
})

describe('serializeSchema', () => {
  it('ends with a newline and is stable', () => {
    const text = serializeSchema({ type: 'string' })
    expect(text.endsWith('\n')).toBe(true)
    expect(text).toBe(serializeSchema({ type: 'string' }))
  })
})

describe('schemaFileName', () => {
  it('kebab-cases the contract name', () => {
    expect(schemaFileName('TurnEvent')).toBe('turn-event.schema.json')
    expect(schemaFileName('TurnState')).toBe('turn-state.schema.json')
  })
})

describe('writeJsonSchemas', () => {
  let dir: string | undefined

  afterEach(async () => {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true })
    dir = undefined
  })

  it('writes one file per schema and returns their names', async () => {
    dir = await mkdtemp(join(tmpdir(), 'sirus-schema-'))
    const written = await writeJsonSchemas(dir)
    expect(written).toEqual(['turn-event.schema.json', 'turn-state.schema.json'])
    const text = await readFile(join(dir, 'turn-state.schema.json'), 'utf8')
    expect(JSON.parse(text)).toEqual(buildJsonSchemas().TurnState)
  })

  it('wraps filesystem failures with context', async () => {
    await expect(writeJsonSchemas('/dev/null/nope')).rejects.toThrow(/Failed to write JSON Schemas/)
  })
})

describe('committed schema files', () => {
  it('match what the Zod contracts generate (run `pnpm --filter @sirus/contracts emit-schemas`)', () => {
    for (const [name, schema] of Object.entries(buildJsonSchemas())) {
      const file = new URL(schemaFileName(name), committedDir)
      expect(readFileSync(file, 'utf8')).toBe(serializeSchema(schema))
    }
  })
})
