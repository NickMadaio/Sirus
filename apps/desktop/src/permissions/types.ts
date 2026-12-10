import type { ComputerPermissions, PermissionKind } from '@sirus/app-api'

/** What the Permissions page needs from the core. */
export interface PermissionsApi {
  /** Where the permissions stand. A check: it never raises a macOS dialog. */
  readonly check: () => Promise<ComputerPermissions>
  /** Raises the macOS dialog for one permission. Only the Grant button calls it. */
  readonly request: (kind: PermissionKind) => Promise<ComputerPermissions>
  /** Makes macOS forget SIRUS's grants (`tccutil reset`). Only the Reset button calls it. */
  readonly reset: () => Promise<ComputerPermissions>
}
