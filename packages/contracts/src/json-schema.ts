import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { ApprovalRequestSchema, ApprovalVerdictSchema } from './approval.js'
import { ChatMessageSchema } from './chat-message.js'
import { SirusErrorDataSchema } from './errors.js'
import { LoadedModelSchema, ModelDetailsSchema, ModelInfoSchema } from './model-info.js'
import { ModelProfileSchema } from './model-profile.js'
import { AnswerSchema, QuestionSchema } from './question.js'
import { TaskRecordSchema } from './task-record.js'
import { ToolCallSchema } from './tool-call.js'
import { ToolResultSchema } from './tool-result.js'
import { ToolSpecSchema } from './tool-spec.js'
import { TraceRecordSchema } from './trace.js'
import { TurnCommandSchema } from './turn-command.js'
import { TurnEventSchema } from './turn-event.js'
import { TurnInputSchema } from './turn-input.js'
import { TurnResultSchema } from './turn-result.js'
import { TurnStateSchema } from './turn-state.js'

export type JsonSchema = Record<string, unknown>

/**
 * Every contract that crosses a process boundary (surfaces, ORION over MCP,
 * files on disk), keyed by contract name in name order. In-process shapes
 * such as ChatRequest and ProviderChunk are not published.
 */
const CONTRACTS = {
  Answer: AnswerSchema,
  ApprovalRequest: ApprovalRequestSchema,
  ApprovalVerdict: ApprovalVerdictSchema,
  ChatMessage: ChatMessageSchema,
  LoadedModel: LoadedModelSchema,
  ModelDetails: ModelDetailsSchema,
  ModelInfo: ModelInfoSchema,
  ModelProfile: ModelProfileSchema,
  Question: QuestionSchema,
  SirusErrorData: SirusErrorDataSchema,
  TaskRecord: TaskRecordSchema,
  ToolCall: ToolCallSchema,
  ToolResult: ToolResultSchema,
  ToolSpec: ToolSpecSchema,
  TraceRecord: TraceRecordSchema,
  TurnCommand: TurnCommandSchema,
  TurnEvent: TurnEventSchema,
  TurnInput: TurnInputSchema,
  TurnResult: TurnResultSchema,
  TurnState: TurnStateSchema,
} as const satisfies Record<string, z.ZodType>

export type ContractName = keyof typeof CONTRACTS

export const CONTRACT_NAMES = Object.freeze(Object.keys(CONTRACTS)) as readonly ContractName[]

/** Convert each Zod contract to a JSON Schema (draft 2020-12). */
export function buildJsonSchemas(): Readonly<Record<ContractName, JsonSchema>> {
  const entries = CONTRACT_NAMES.map((name): readonly [ContractName, JsonSchema] => [
    name,
    z.toJSONSchema(CONTRACTS[name]),
  ])
  return Object.fromEntries(entries) as Record<ContractName, JsonSchema>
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
