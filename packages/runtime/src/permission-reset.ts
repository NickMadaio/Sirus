import { SirusError } from '@sirus/contracts'
import type { ExecFn } from '@sirus/platform'

const TCCUTIL = '/usr/bin/tccutil'

/** The bundle ids macOS may have grants for: the helper (the one that is checked) and the app. */
const BUNDLE_IDS = ['app.sirus.helper', 'app.sirus.desktop'] as const
const SERVICES = ['Accessibility', 'ScreenCapture'] as const

export interface TccResetCommand {
  readonly service: (typeof SERVICES)[number]
  readonly bundleId: (typeof BUNDLE_IDS)[number]
}

export const TCC_RESET_COMMANDS: readonly TccResetCommand[] = BUNDLE_IDS.flatMap((bundleId) =>
  SERVICES.map((service) => ({ service, bundleId })),
)

const SERVICE_NAMES: Readonly<Record<TccResetCommand['service'], string>> = {
  Accessibility: 'Accessibility',
  ScreenCapture: 'Screen Recording',
}
const APP_NAMES: Readonly<Record<TccResetCommand['bundleId'], string>> = {
  'app.sirus.helper': 'SIRUS Helper',
  'app.sirus.desktop': 'SIRUS',
}

async function runOne(
  exec: ExecFn,
  { service, bundleId }: TccResetCommand,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  try {
    const result = await exec(TCCUTIL, ['reset', service, bundleId], {
      ...(signal === undefined ? {} : { signal }),
    })
    if (result.code === 0) return undefined
    return result.stderr.trim() || `exit ${String(result.code)}`
  } catch (error) {
    return error instanceof Error ? error.message : 'could not run'
  }
}

/**
 * Makes macOS forget what it recorded for SIRUS, so the next Grant starts clean. macOS keys a
 * grant to the app's code signature; a rebuilt, ad-hoc signed SIRUS no longer matches an old
 * grant even though its switch still looks on. Runs only when the user asks. Every entry is
 * tried even if one fails; the error names those that failed and keeps tccutil's own words in
 * its cause, not its message.
 */
export async function resetTccEntries(exec: ExecFn, signal?: AbortSignal): Promise<void> {
  const failures: { readonly label: string; readonly why: string }[] = []
  for (const command of TCC_RESET_COMMANDS) {
    const why = await runOne(exec, command, signal)
    if (why !== undefined) {
      failures.push({
        label: `${SERVICE_NAMES[command.service]} for ${APP_NAMES[command.bundleId]}`,
        why,
      })
    }
  }
  if (failures.length === 0) return
  throw new SirusError(
    'tool_failed',
    `SIRUS could not reset ${failures.map((f) => f.label).join(', ')}. Remove SIRUS in System Settings with the minus button instead.`,
    { cause: new Error(failures.map((f) => `${f.label}: ${f.why}`).join('; ')) },
  )
}
