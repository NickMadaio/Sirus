import {
  createToolRegistry,
  defineTool,
  toolError,
  toolOk,
  toIsoTimestamp,
  type Clock,
  type ToolDefinition,
  type ToolRegistry,
} from '@sirus/contracts'
import { z } from 'zod'
import { MathError, evaluateExpression } from './safe-math.js'

/**
 * DEMO TOOLS. Three harmless tools so the M1 core can be tried from a terminal.
 * They touch nothing: no files, no network, no shell. Real tools arrive later.
 */
export function createDemoTools(clock: Clock): readonly ToolDefinition[] {
  const getTime = defineTool({
    name: 'get_time',
    description: 'Get the current date and time (UTC, ISO 8601).',
    inputSchema: z.object({}),
    tier: 'auto',
    sideEffects: 'none',
    run: () => Promise.resolve(toolOk(toIsoTimestamp(clock.now()))),
  })
  const calculate = defineTool({
    name: 'calculate',
    description:
      'Evaluate an arithmetic expression with + - * / % ^ and parentheses, e.g. "17*23".',
    inputSchema: z.object({ expr: z.string().min(1).describe('the arithmetic expression') }),
    tier: 'auto',
    sideEffects: 'none',
    run: ({ expr }) => {
      try {
        return Promise.resolve(toolOk(String(evaluateExpression(expr))))
      } catch (error) {
        if (!(error instanceof MathError)) throw error
        return Promise.resolve(toolError('tool_failed', error.message))
      }
    },
  })
  const echoNote = defineTool({
    name: 'echo_note',
    description: 'Echo a short note back. Saves nothing.',
    inputSchema: z.object({ text: z.string().describe('the note') }),
    tier: 'auto',
    sideEffects: 'none',
    run: ({ text }) => Promise.resolve(toolOk(text)),
  })
  return [getTime, calculate, echoNote]
}

export function createDemoRegistry(clock: Clock): ToolRegistry {
  return createToolRegistry(createDemoTools(clock))
}
