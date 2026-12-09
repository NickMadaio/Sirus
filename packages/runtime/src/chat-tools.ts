import { z } from 'zod'
import {
  defineTool,
  toIsoTimestamp,
  toolOk,
  type Clock,
  type ToolDefinition,
} from '@sirus/contracts'

/** The one tool a plain chat has: it can ask what time it is. */
export function createGetTimeTool(clock: Clock): ToolDefinition {
  return defineTool({
    name: 'get_time',
    description: 'Get the current date and time (UTC, ISO 8601).',
    inputSchema: z.object({}),
    tier: 'auto',
    sideEffects: 'none',
    run: () => Promise.resolve(toolOk(toIsoTimestamp(clock.now()))),
  })
}
