import { z } from 'zod'
import { defineTool, toolOk, type ToolDefinition } from '@sirus/contracts'
import { failed, notAvailable, oneLine, runChecked, type OsAwarenessDeps } from './deps.js'
import { parseVisibleApps } from './lsappinfo.js'

export const MAX_RUNNING_APPS = 40

export function createRunningAppsTool(deps: OsAwarenessDeps): ToolDefinition {
  return defineTool({
    name: 'running_apps',
    description: 'List the apps that are open and visible now (names only).',
    inputSchema: z.strictObject({}),
    tier: 'auto',
    sideEffects: 'none',
    async run(_input, ctx) {
      if (deps.platform !== 'darwin') return notAvailable()
      try {
        const names = parseVisibleApps(
          await runChecked(deps, 'lsappinfo', ['visibleProcessList'], ctx.signal),
        )
        const shown = names.slice(0, MAX_RUNNING_APPS).map((name) => oneLine(name, 80))
        const more = names.length - shown.length
        const body = shown.length === 0 ? 'No visible apps.' : shown.join('\n')
        return toolOk(more > 0 ? `${body}\n(${String(more)} more not shown)` : body, {
          untrusted: true,
        })
      } catch (error) {
        return failed('list the open apps', error)
      }
    },
  })
}
