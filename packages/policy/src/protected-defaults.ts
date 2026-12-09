/** A place SIRUS must never write to, and reads with care. `rel` is under the home folder. */
export interface ProtectedEntry {
  readonly path: string
  readonly reason: string
  /** Holds secrets: even reading it needs a yes. System folders are protected from writes only. */
  readonly secret: boolean
}

const HOME_RELATIVE: readonly (readonly [string, string])[] = [
  ['.ssh', 'SSH keys'],
  ['.aws', 'cloud credentials'],
  ['.gnupg', 'GPG keys'],
  ['.config/gcloud', 'cloud credentials'],
  ['.azure', 'cloud credentials'],
  ['.kube', 'cluster credentials'],
  ['.docker/config.json', 'registry credentials'],
  ['.netrc', 'saved logins'],
  ['.npmrc', 'package registry tokens'],
  ['.pypirc', 'package registry tokens'],
  ['.git-credentials', 'saved git logins'],
  ['.config/gh', 'GitHub credentials'],
  ['.zsh_history', 'shell history'],
  ['.bash_history', 'shell history'],
  ['.zshrc', 'shell startup files'],
  ['.zprofile', 'shell startup files'],
  ['.zshenv', 'shell startup files'],
  ['.bashrc', 'shell startup files'],
  ['.bash_profile', 'shell startup files'],
  ['.profile', 'shell startup files'],
  ['.gitconfig', 'git settings'],
  ['Library/Keychains', 'the keychain'],
  ['Library/LaunchAgents', 'login items'],
  ['Library/Application Support/com.apple.TCC', 'privacy permissions'],
  ['Library/Cookies', 'browser cookies'],
]

const SYSTEM_PATHS: readonly (readonly [string, string])[] = [
  ['/System', 'system files'],
  ['/usr', 'system files'],
  ['/bin', 'system files'],
  ['/sbin', 'system files'],
  ['/etc', 'system files'],
  ['/private/etc', 'system files'],
  ['/var/root', 'the root account'],
  ['/Library/Keychains', 'the keychain'],
  ['/Library', 'system files'],
  ['/dev', 'devices'],
]

const SECRET_REASONS = new Set([
  'SSH keys',
  'cloud credentials',
  'GPG keys',
  'cluster credentials',
  'registry credentials',
  'saved logins',
  'package registry tokens',
  'saved git logins',
  'GitHub credentials',
  'shell history',
  'shell startup files',
  'the keychain',
  'privacy permissions',
  'browser cookies',
  'the root account',
])

/** The built-in protected places: credentials, shell startup files, the keychain, system folders. */
export function defaultProtected(home: string | undefined): readonly ProtectedEntry[] {
  const homes =
    home === undefined || home === ''
      ? []
      : HOME_RELATIVE.map(([rel, reason]) => ({
          path: `${home.replace(/\/+$/, '')}/${rel}`,
          reason,
          secret: SECRET_REASONS.has(reason),
        }))
  const system = SYSTEM_PATHS.map(([path, reason]) => ({
    path,
    reason,
    secret: SECRET_REASONS.has(reason),
  }))
  return [...homes, ...system]
}

/** Top-level folders that are never a sensible target for a recursive delete or permission change. */
export const TOP_LEVEL_DIRS: ReadonlySet<string> = new Set([
  '/',
  '/Users',
  '/home',
  '/Volumes',
  '/private',
  '/var',
  '/opt',
  '/Applications',
  '/tmp',
  '/mnt',
  '/root',
  '/srv',
  '/cores',
])
