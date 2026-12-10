import type { PermissionsCheck, Settings, SetupPermissions } from '@sirus/app-api'
import { DEFAULT_DENY_LIST } from '@sirus/computer'
import {
  checkComputerPermissions,
  isHelperInstalled,
  permissionsUnavailable,
  type PermissionsLookup,
} from '@sirus/runtime'
import type { SetupDeps } from './types.js'

export const MAC_EXPLANATION =
  'To use apps on your Mac, SIRUS needs a few permissions that macOS controls. ' +
  'Press Grant on each one you want: macOS asks you then, you can say no, and you can change it later in System Settings.'

export const OTHER_EXPLANATION =
  'On this system there are no operating-system permission prompts for using apps. ' +
  "SIRUS's own per-app question is the only gate: it asks before touching any app."

const MAC_ITEMS = [
  {
    id: 'accessibility',
    name: 'Accessibility',
    why: 'Lets SIRUS read what is on screen in an app and click or type in it, only in apps you approve.',
  },
  {
    id: 'screenRecording',
    name: 'Screen Recording',
    why: 'Lets SIRUS read text from a window when an app does not describe itself. SIRUS does not record video.',
  },
] as const

function lookupOf(deps: SetupDeps, settings: Settings): PermissionsLookup {
  return {
    enabled: settings.computerUse === true,
    platform: deps.platform,
    dataDir: deps.dataDir,
    env: deps.env,
    ...deps.permissions,
  }
}

function checkNote(reason: string | undefined): string {
  return reason ?? 'Checking reads the current status. It never opens a system prompt.'
}

/** What the permissions step shows. It starts no helper and asks the OS for nothing. */
export function describePermissions(deps: SetupDeps, settings: Settings): SetupPermissions {
  const lookup = lookupOf(deps, settings)
  const mac = deps.platform === 'darwin'
  const reason = permissionsUnavailable(lookup)
  return {
    platform: deps.platform,
    osPrompts: mac,
    explanation: mac ? MAC_EXPLANATION : OTHER_EXPLANATION,
    items: mac ? MAC_ITEMS.map((item) => ({ ...item })) : [],
    blockedApps: {
      appNames: [...DEFAULT_DENY_LIST.appNames],
      bundleIds: [...DEFAULT_DENY_LIST.bundleIds],
      bundlePatterns: [...DEFAULT_DENY_LIST.bundlePatterns],
      titleMarkers: [...DEFAULT_DENY_LIST.titleMarkers],
    },
    computerUse: {
      enabled: settings.computerUse === true,
      helperInstalled: mac && isHelperInstalled(lookup),
    },
    canCheck: reason === undefined,
    checkNote: checkNote(reason),
  }
}

/** Report the OS permissions, only when computer use is on and the helper is installed. */
export async function checkPermissions(
  deps: SetupDeps,
  settings: Settings,
): Promise<PermissionsCheck> {
  const report = await checkComputerPermissions({
    ...lookupOf(deps, settings),
    exec: deps.exec,
    ...deps.permissions,
  })
  if (report.status === 'unavailable') return report
  const missing = [
    ...(report.accessibility ? [] : ['Accessibility']),
    ...(report.screenRecording ? [] : ['Screen Recording']),
  ]
  return {
    status: 'checked',
    accessibility: report.accessibility,
    screenRecording: report.screenRecording,
    note:
      missing.length === 0
        ? 'Both permissions are granted.'
        : `Not granted yet: ${missing.join(' and ')}. macOS will ask when an app is first used, or you can allow it in System Settings > Privacy & Security.`,
  }
}
