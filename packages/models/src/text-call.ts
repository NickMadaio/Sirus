import type { ToolSpec } from '@sirus/contracts'

/** A tool call read out of plain text. */
export interface TextCall {
  readonly name: string
  readonly arguments: Readonly<Record<string, unknown>>
}

const THINK_BLOCK = /<think>[\s\S]*?<\/think>/g

/** The probe's text protocol: one line `CALL: {"name": ..., "arguments": {...}}`. */
export function textProtocolPrompt(tools: readonly ToolSpec[]): string {
  const listing = tools
    .map((t) => `- ${t.name}: ${t.description} ${JSON.stringify(t.parameters)}`)
    .join('\n')
  return [
    'You can use tools. To call one, reply with exactly one line and nothing else:',
    'CALL: {"name": "<tool name>", "arguments": {<arguments>}}',
    'If no tool is needed, answer normally.',
    `Tools:\n${listing}`,
  ].join('\n')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Every top-level balanced `{...}` span in `text`, string-aware. */
function objectSpans(text: string): readonly string[] {
  const spans: string[] = []
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i)
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') {
      if (depth === 0) start = i
      depth += 1
    } else if (ch === '}' && depth > 0) {
      depth -= 1
      if (depth === 0) spans.push(text.slice(start, i + 1))
    }
  }
  return spans
}

function asCall(value: unknown, tools: readonly ToolSpec[]): TextCall | undefined {
  if (!isRecord(value) || typeof value.name !== 'string') return undefined
  const wanted = value.name.trim().toLowerCase()
  const tool = tools.find((t) => t.name.toLowerCase() === wanted)
  if (!tool) return undefined
  const raw = value.arguments ?? value.args ?? {}
  const args = typeof raw === 'string' ? safeParse(raw) : raw
  return isRecord(args) ? { name: tool.name, arguments: args } : undefined
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * Pull a tool call out of free text: thinking blocks are dropped, the first
 * JSON object naming a known tool wins. Tolerates `args`, stringified
 * arguments and a wrong-case tool name; anything else is "no call".
 */
export function parseTextCall(raw: string, tools: readonly ToolSpec[]): TextCall | undefined {
  const text = raw.replace(THINK_BLOCK, '')
  for (const span of objectSpans(text)) {
    const call = asCall(safeParse(span), tools)
    if (call) return call
  }
  return undefined
}
