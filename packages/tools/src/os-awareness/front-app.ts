import { z } from 'zod'
import { defineTool, toolOk, type ToolDefinition } from '@sirus/contracts'
import { failed, notAvailable, oneLine, runChecked, type OsAwarenessDeps } from './deps.js'
import { parseAppInfo, parseFrontAsn } from './lsappinfo.js'

export function createFrontAppTool(deps: OsAwarenessDeps): ToolDefinition {
  return defineTool({
    name: 'front_app',
    description:
      'Say which app is in front now (name and bundle id), and its window title if allowed.',
    inputSchema: z.strictObject({}),
    tier: 'auto',
    sideEffects: 'none',
    async run(_input, ctx) {
      if (deps.platform !== 'darwin') return notAvailable()
      try {
        const asn = parseFrontAsn(await runChecked(deps, 'lsappinfo', ['front'], ctx.signal))
        const info = parseAppInfo(
          await runChecked(
            deps,
            'lsappinfo',
            ['info', '-only', 'name', '-only', 'bundleid', asn],
            ctx.signal,
          ),
        )
        const title = await deps.windowTitle?.(info, ctx.signal).catch(() => undefined)
        const lines = [
          `App: ${oneLine(info.name)}`,
          `Bundle id: ${info.bundleId ?? 'unknown'}`,
          ...(title === undefined || title === '' ? [] : [`Window title: ${oneLine(title, 200)}`]),
        ]
        return toolOk(lines.join('\n'), { untrusted: title !== undefined })
      } catch (error) {
        return failed('find the front app', error)
      }
    },
  })
}
