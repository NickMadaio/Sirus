import type { ToolDefinition } from '@sirus/contracts'
import type { OsAwarenessDeps } from './deps.js'
import { createFindFilesTool } from './find-files.js'
import { createFrontAppTool } from './front-app.js'
import { createRunningAppsTool } from './running-apps.js'
import { createSystemStatusTool } from './system-status.js'

export type { FrontAppInfo, OsAwarenessDeps } from './deps.js'
export { NOT_AVAILABLE_MESSAGE } from './deps.js'

/**
 * The small read-only set every skill gets: what is in front, what is open, the system, files.
 * Empty off macOS, so a model is never offered tools that can only say "not available".
 */
export function createOsAwarenessTools(deps: OsAwarenessDeps): readonly ToolDefinition[] {
  if (deps.platform !== 'darwin') return []
  return [
    createFrontAppTool(deps),
    createRunningAppsTool(deps),
    createSystemStatusTool(deps),
    createFindFilesTool(deps),
  ]
}
