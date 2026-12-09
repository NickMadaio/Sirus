import type { OutputFormat, ToolSpec } from '@sirus/contracts'
import { anyOfActionSchema, flatActionSchema } from '../action-schema.js'
import { ask, type ChatOutcome, type ProbeContext } from '../chat-outcome.js'
import { pickTools } from '../fake-tools.js'
import { JSON_MODE_MIN_PASSES } from '../thresholds.js'
import { validateArgs } from '../validate-args.js'
import { result, system, user } from './helpers.js'

interface Case {
  readonly prompt: string
  /** The tool expected, or `final` for a plain answer. */
  readonly expect: string
}

const CASES: readonly Case[] = [
  { prompt: 'What is the weather in Oslo?', expect: 'get_weather' },
  { prompt: 'What is 17 plus 25?', expect: 'add' },
  { prompt: 'Search the docs for the refund policy.', expect: 'search_docs' },
  { prompt: 'Open the file /data/a.txt', expect: 'read_file' },
  { prompt: 'Just say hello, no tools needed.', expect: 'final' },
]

function systemPrompt(tools: readonly ToolSpec[]): string {
  const listing = tools.map((t) => `- ${t.name}: ${t.description} ${JSON.stringify(t.parameters)}`)
  return [
    'You can use tools. Reply with one JSON object:',
    '{"tool":"<name>","args":{...}} to call a tool, or {"final":"<answer>"} to answer directly.',
    `Tools:\n${listing.join('\n')}`,
  ].join('\n')
}

function parseObject(text: string): Readonly<Record<string, unknown>> | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

function caseOk(out: ChatOutcome, expect: string, tools: readonly ToolSpec[]): boolean {
  const value = parseObject(out.content)
  if (!value) return false
  if (expect === 'final') return typeof value.final === 'string' || value.tool === 'final'
  const tool = tools.find((t) => t.name === value.tool)
  const args = value.args
  if (value.tool !== expect || !tool || typeof args !== 'object' || args === null) return false
  return validateArgs(tool.parameters, args as Record<string, unknown>).length === 0
}

async function round(
  ctx: ProbeContext,
  tools: readonly ToolSpec[],
  format: OutputFormat,
  think: boolean | undefined,
): Promise<{ passed: number; errors: number }> {
  let passed = 0
  let errors = 0
  for (const { prompt, expect } of CASES) {
    const out = await ask(ctx, {
      messages: [system(systemPrompt(tools)), user(prompt)],
      format,
      ...(think === undefined ? {} : { think }),
    })
    if (out.error !== undefined) errors += 1
    if (caseOk(out, expect, tools)) passed += 1
  }
  return { passed, errors }
}

/**
 * T6: schema-constrained JSON with no `tools`, once with `think:false` and once
 * with thinking left at the default. Falls back to a flat schema if the runtime
 * rejects the `anyOf` form on every call.
 */
export async function runT6(ctx: ProbeContext) {
  const tools = pickTools('get_weather', 'add', 'search_docs', 'read_file')
  const notes: string[] = []
  let style = 'anyOf'
  let format = anyOfActionSchema(tools)
  let off = await round(ctx, tools, format, false)
  if (off.errors === CASES.length) {
    notes.push('anyOf schema rejected by the runtime; fell back to a flat schema')
    style = 'flat'
    format = flatActionSchema(tools)
    off = await round(ctx, tools, format, false)
  }
  const on = await round(ctx, tools, format, undefined)
  const jsonReliability = off.passed / CASES.length
  return result(
    'T6',
    'schema-constrained JSON',
    off.passed >= JSON_MODE_MIN_PASSES,
    {
      jsonReliability,
      jsonWithThinkOk: on.passed === CASES.length,
      thinkDefaultPassed: on.passed,
      schemaStyle: style,
    },
    notes,
  )
}
