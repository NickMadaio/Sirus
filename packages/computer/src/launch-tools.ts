import { defineTool, toolError, toolOk, type ToolDefinition } from '@sirus/contracts'
import { ClipboardSetInput, OpenAppInput, OpenUrlInput } from './computer-tools.js'
import { DEFAULT_SETTLE_MS, type ComputerRuntime } from './computer-runtime.js'
import { helperFailure } from './app-access.js'
import { matchDenyList } from './deny-list.js'

const LOOKS_LIKE_BUNDLE_ID = /^[A-Za-z0-9-]+(\.[A-Za-z0-9_-]+)+$/

export function createLaunchTools(runtime: ComputerRuntime): readonly ToolDefinition[] {
  const { deps } = runtime

  const openApp = defineTool({
    name: 'computer_open_app',
    description:
      'Open or switch to an app by name or bundle id. It then needs permission before SIRUS can look at it.',
    inputSchema: OpenAppInput,
    tier: 'auto',
    sideEffects: 'local',
    async run(input) {
      const isBundle = LOOKS_LIKE_BUNDLE_ID.test(input.app)
      const denied = matchDenyList(
        { bundleId: isBundle ? input.app : '', name: isBundle ? '' : input.app },
        deps.broker.denyList,
      )
      if (denied !== undefined) {
        return toolError('policy_denied', `SIRUS will not open ${input.app}: ${denied.reason}.`)
      }
      try {
        const result = await deps.helper.call(
          'open_app',
          isBundle ? { bundleId: input.app } : { name: input.app },
        )
        if (!result.ok) return toolError('tool_failed', `Could not open ${input.app}.`)
        await deps.sleep(deps.settleMs ?? DEFAULT_SETTLE_MS)
        return toolOk(`Opened ${input.app}. Use computer_snapshot to see it.`)
      } catch (error) {
        return helperFailure(`open ${input.app}`, error)
      }
    },
  })

  const openUrl = defineTool({
    name: 'computer_open_url',
    description: 'Open an http or https link in the default browser.',
    inputSchema: OpenUrlInput,
    tier: 'confirm',
    sideEffects: 'external',
    async run(input) {
      try {
        const result = await deps.helper.call('open_url', { url: input.url })
        if (!result.ok) return toolError('tool_failed', 'The browser did not open the link.')
        await deps.sleep(deps.settleMs ?? DEFAULT_SETTLE_MS)
        return toolOk(`Opened ${input.url}. Use computer_snapshot to read the page.`)
      } catch (error) {
        return helperFailure('open the link', error)
      }
    },
  })

  const clipboardSet = defineTool({
    name: 'computer_clipboard_set',
    description:
      'Put text on the clipboard so computer_paste can paste it. Replaces what was there.',
    inputSchema: ClipboardSetInput,
    tier: 'confirm',
    sideEffects: 'local',
    async run(input) {
      try {
        const result = await deps.helper.call('clipboard_set', { text: input.text })
        if (!result.ok) return toolError('tool_failed', 'The clipboard could not be set.')
        return toolOk(`Copied ${String(result.length)} characters to the clipboard.`)
      } catch (error) {
        return helperFailure('set the clipboard', error)
      }
    },
  })

  return [openApp, openUrl, clipboardSet] as readonly ToolDefinition[]
}
