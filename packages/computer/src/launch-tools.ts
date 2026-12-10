import { defineTool, toolError, toolOk, type ToolDefinition } from '@sirus/contracts'
import { ClipboardSetInput, OpenAppInput, OpenUrlInput } from './computer-tools.js'
import { DEFAULT_SETTLE_MS, type ComputerRuntime } from './computer-runtime.js'
import { helperFailure } from './app-access.js'
import { matchDenyList, normalizeAppName, type AppRef } from './deny-list.js'

/** An open_app request read both as a bundle id and as an app name, so neither can dodge the list. */
function openCandidates(input: string): readonly AppRef[] {
  return [
    { bundleId: input.trim(), name: '' },
    { bundleId: '', name: normalizeAppName(input) },
    { bundleId: '', name: input },
  ]
}

/** SIRUS's own app and helper: opening them would only put SIRUS in front of the user's app. */
const OWN_APPS: ReadonlySet<string> = new Set([
  'sirus',
  'sirus helper',
  'app.sirus.desktop',
  'app.sirus.helper',
])

const OWN_APP_MESSAGE =
  "SIRUS cannot open or operate itself. The user's app is the one behind SIRUS: use " +
  'computer_snapshot to see the app that was in front before SIRUS, or open the app the user named.'

const LOOKS_LIKE_BUNDLE_ID = /^[A-Za-z0-9-]+(\.[A-Za-z0-9_-]+)+$/

export function createLaunchTools(runtime: ComputerRuntime): readonly ToolDefinition[] {
  const { deps } = runtime

  const openApp = defineTool({
    name: 'computer_open_app',
    description:
      'Open or switch to an app by name or bundle id. It then needs permission before SIRUS can look at it.',
    inputSchema: OpenAppInput,
    // The target app has no grant yet, so the general gate asks before it is opened.
    tier: 'confirm',
    sideEffects: 'local',
    async run(input, ctx) {
      if (OWN_APPS.has(input.app.trim().toLowerCase())) {
        return toolError('policy_denied', OWN_APP_MESSAGE)
      }
      const isBundle = LOOKS_LIKE_BUNDLE_ID.test(input.app)
      const denied = openCandidates(input.app)
        .map((candidate) => matchDenyList(candidate, deps.broker.denyList))
        .find((match) => match !== undefined)
      if (denied !== undefined) {
        return toolError('policy_denied', `SIRUS will not open ${input.app}: ${denied.reason}.`)
      }
      try {
        const result = await deps.helper.call(
          'open_app',
          isBundle ? { bundleId: input.app } : { name: input.app },
          { signal: ctx.signal },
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
    async run(input, ctx) {
      try {
        const result = await deps.helper.call(
          'open_url',
          { url: input.url },
          { signal: ctx.signal },
        )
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
    async run(input, ctx) {
      try {
        // Whatever was there is gone either way, so forget it before trusting the new text.
        runtime.clipboard.set(undefined)
        const result = await deps.helper.call(
          'clipboard_set',
          { text: input.text },
          { signal: ctx.signal },
        )
        if (!result.ok) return toolError('tool_failed', 'The clipboard could not be set.')
        runtime.clipboard.set(input.text)
        return toolOk(`Copied ${String(result.length)} characters to the clipboard.`)
      } catch (error) {
        return helperFailure('set the clipboard', error)
      }
    },
  })

  return [openApp, openUrl, clipboardSet] as readonly ToolDefinition[]
}
