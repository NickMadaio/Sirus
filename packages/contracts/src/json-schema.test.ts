import { readFileSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CONTRACT_NAMES, buildJsonSchemas, schemaFileName, serializeSchema } from './json-schema.js'
import { writeJsonSchemas } from './write-schemas.js'

const committedDir = new URL('../schema/', import.meta.url)

describe('buildJsonSchemas', () => {
  const schemas = buildJsonSchemas()

  it('emits one schema per boundary contract, in name order', () => {
    expect(Object.keys(schemas)).toEqual([
      'Answer',
      'ApprovalRequest',
      'ApprovalVerdict',
      'ChatMessage',
      'LoadRequest',
      'LoadedModel',
      'ModelDetails',
      'ModelInfo',
      'ModelProfile',
      'Question',
      'SirusErrorData',
      'SurfaceClaim',
      'SystemMemory',
      'TaskRecord',
      'ToolCall',
      'ToolResult',
      'ToolSpec',
      'TraceRecord',
      'TurnCommand',
      'TurnEvent',
      'TurnInput',
      'TurnResult',
      'TurnState',
    ])
    expect(CONTRACT_NAMES).toEqual(Object.keys(schemas))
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

  it('describes TurnEvent as one closed object per event type', () => {
    const variants = schemas.TurnEvent.oneOf as readonly Record<string, unknown>[]
    expect(variants.length).toBeGreaterThanOrEqual(18)
    for (const variant of variants) {
      expect(variant).toMatchObject({
        type: 'object',
        additionalProperties: false,
        required: expect.arrayContaining(['turnId', 'seq', 'ts', 'type']) as unknown,
      })
    }
  })

  it('describes ModelProfile with every probe test required', () => {
    const tests = (schemas.ModelProfile.properties as Record<string, Record<string, unknown>>).tests
    expect(tests?.required).toEqual([
      'T0',
      'T1',
      'T2',
      'T3',
      'T4',
      'T5',
      'T6',
      'T7',
      'T8',
      'T9',
      'T10',
    ])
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
    expect(schemaFileName('SirusErrorData')).toBe('sirus-error-data.schema.json')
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
    expect(written).toEqual(CONTRACT_NAMES.map(schemaFileName))
    expect(written).toContain('model-profile.schema.json')
    const text = await readFile(join(dir, 'turn-state.schema.json'), 'utf8')
    expect(JSON.parse(text)).toEqual(buildJsonSchemas().TurnState)
  })

  it('wraps filesystem failures with context', async () => {
    await expect(writeJsonSchemas('/dev/null/nope')).rejects.toThrow(/Failed to write JSON Schemas/)
  })
})

describe('committed schema files', () => {
  it('are exactly the generated set, with no stale files', () => {
    const committed = readdirSync(committedDir).filter((name) => name.endsWith('.schema.json'))
    expect(committed.sort()).toEqual(CONTRACT_NAMES.map(schemaFileName).sort())
  })

  it('match what the Zod contracts generate (run `pnpm --filter @sirus/contracts emit-schemas`)', () => {
    for (const [name, schema] of Object.entries(buildJsonSchemas())) {
      const file = new URL(schemaFileName(name), committedDir)
      expect(readFileSync(file, 'utf8')).toBe(serializeSchema(schema))
    }
  })
})
