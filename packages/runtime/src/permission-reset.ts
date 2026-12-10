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

/**
 * Makes macOS forget what it recorded for SIRUS, so the next Grant starts clean. macOS keys a
 * grant to the app's code signature; a rebuilt, ad-hoc signed SIRUS no longer matches an old
 * grant even though its switch still looks on. Runs only when the user asks.
 */
export async function resetTccEntries(exec: ExecFn): Promise<void> {
  for (const { service, bundleId } of TCC_RESET_COMMANDS) {
    try {
      const result = await exec(TCCUTIL, ['reset', service, bundleId])
      if (result.code !== 0) throw new Error(result.stderr.trim() || `exit ${String(result.code)}`)
    } catch (error) {
      const why = error instanceof Error ? error.message : 'unknown error'
      throw new SirusError(
        'tool_failed',
        `SIRUS could not reset ${service} for ${bundleId}: ${why}`,
      )
    }
  }
}
