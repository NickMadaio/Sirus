/** The project's public address, the same as `repository` in the root package.json (a test keeps them equal). */
export const SIRUS_REPO_URL = 'https://github.com/NickMadaio/Sirus'

/**
 * The User-Agent for reference APIs. Wikimedia asks every client to say who it is, and gives
 * anonymous ones the lowest rate tier. It names the product and its public page, nothing about the user.
 */
export function sirusUserAgent(version: string): string {
  return `SIRUS/${version} (+${SIRUS_REPO_URL})`
}
