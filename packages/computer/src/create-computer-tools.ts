import type { ToolDefinition } from '@sirus/contracts'
import { createActTools } from './act-tools.js'
import {
  createClipboardTracker,
  createObservationMemory,
  createSerialQueue,
  type ComputerDeps,
  type ComputerRuntime,
} from './computer-runtime.js'
import { createLaunchTools } from './launch-tools.js'
import { createReadTools } from './read-tools.js'

/**
 * A tool call includes the time the user spends on an approval card, so the loop's default
 * 60 seconds would cut a slow human off. Helper calls have their own, shorter timeouts.
 */
export const TOOL_TIMEOUT_MS = 15 * 60_000

/**
 * The computer-use tools, ready for a tool registry. Every tool that touches an app goes through
 * the app permission broker (deny list, per-app grants) and, for actions, the sensitive-action
 * classifier. Each call to this function gets its own memory of what was last seen.
 */
export function createComputerTools(deps: ComputerDeps): readonly ToolDefinition[] {
  const runtime: ComputerRuntime = {
    deps,
    memory: createObservationMemory(),
    clipboard: createClipboardTracker(),
    actions: createSerialQueue(),
  }
  const tools = [
    ...createReadTools(runtime),
    ...createActTools(runtime),
    ...createLaunchTools(runtime),
  ]
  return tools.map((tool) => ({ ...tool, timeoutMs: tool.timeoutMs ?? TOOL_TIMEOUT_MS }))
}
