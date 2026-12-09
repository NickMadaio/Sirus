import { join } from 'node:path'

/** Where SIRUS keeps its browser: the downloaded binary, the profile and the install record. */
export const browserRoot = (dataDir: string): string => join(dataDir, 'browser')

/** One downloaded version of the browser. */
export const versionDir = (dataDir: string, version: string): string =>
  join(browserRoot(dataDir), version)

/** The persistent profile (cookies, local storage). Never inside a version folder. */
export const profileDir = (dataDir: string): string => join(browserRoot(dataDir), 'profile')

/** What was installed: version, file hashes. Written last, so its presence means a finished install. */
export const installRecordPath = (dataDir: string): string =>
  join(browserRoot(dataDir), 'install.json')

/** The first-seen hash of each downloaded archive (trust on first use). */
export const pinsPath = (dataDir: string): string => join(browserRoot(dataDir), 'pins.json')
