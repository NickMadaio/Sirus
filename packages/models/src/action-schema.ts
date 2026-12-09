import type { OutputFormat, ToolSpec } from '@sirus/contracts'

/**
 * The JSON call mode's output shape: `{"tool": name, "args": {...}}` to call a
 * tool, or `{"final": text}` to answer. Written as a root object with `anyOf`,
 * one branch per tool.
 */
export function anyOfActionSchema(tools: readonly ToolSpec[]): OutputFormat {
  const branches = tools.map((tool) => ({
    type: 'object',
    properties: { tool: { const: tool.name }, args: tool.parameters },
    required: ['tool', 'args'],
  }))
  const answer = {
    type: 'object',
    properties: { final: { type: 'string' } },
    required: ['final'],
  }
  return { type: 'object', anyOf: [...branches, answer] }
}

/** The same shape without `anyOf`, for runtimes whose grammar converter rejects it. */
export function flatActionSchema(tools: readonly ToolSpec[]): OutputFormat {
  return {
    type: 'object',
    properties: {
      tool: { type: 'string', enum: tools.map((t) => t.name) },
      args: { type: 'object' },
      final: { type: 'string' },
    },
  }
}
