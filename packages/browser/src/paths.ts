import { join } from 'node:path'

/** Where SIRUS keeps its browser: the downloaded binary, the install record and run state. */
export const browserRoot = (dataDir: string): string => join(dataDir, 'browser')

/** One downloaded version of the browser. */
export const versionDir = (dataDir: string, version: string): string =>
  join(browserRoot(dataDir), version)

/**
 * The persistent profile older versions kept (cookies, local storage). It is no longer used:
 * it is deleted at the next launch.
 */
export const legacyProfileDir = (dataDir: string): string => join(browserRoot(dataDir), 'profile')

/**
 * A profile kept between runs. Only used when the off-by-default `persistentProfile` option is
 * on; otherwise every launch gets a throwaway one (see `runProfileDir`).
 */
export const persistentProfileDir = (dataDir: string): string =>
  join(browserRoot(dataDir), 'persistent-profile')

/** Throwaway profiles start with this name; one per launch, deleted when the browser stops. */
export const RUN_PROFILE_PREFIX = 'run-'

/** The process id of the running browser, so a crash can be cleaned up at the next start. */
export const pidFilePath = (dataDir: string): string => join(browserRoot(dataDir), 'browser.pid')

/** What was installed: version, file hashes. Written last, so its presence means a finished install. */
export const installRecordPath = (dataDir: string): string =>
  join(browserRoot(dataDir), 'install.json')

/**
 * The first-seen hash of each downloaded archive (trust on first use). Outside the browser
 * folder, so removing the browser keeps it, and a later download is still checked.
 */
export const pinsPath = (dataDir: string): string => join(dataDir, 'browser-pins.json')
