import type { ComputerPermissions, PermissionKind } from '@sirus/app-api'

interface Grants {
  readonly accessibility: boolean
  readonly screenRecording: boolean
}

/** The two macOS permissions as `?mock` shows them: off until Grant is pressed, then on. */
export function createMockPermissions(): {
  readonly check: () => Promise<ComputerPermissions>
  readonly request: (kind: PermissionKind) => Promise<ComputerPermissions>
} {
  let grants: Grants = { accessibility: false, screenRecording: false }
  const report = (): ComputerPermissions => ({ status: 'checked', ...grants })
  return {
    check: () => Promise.resolve(report()),
    request: (kind) => {
      grants = { ...grants, [kind]: true }
      return Promise.resolve(report())
    },
  }
}
