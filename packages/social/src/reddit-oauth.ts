/**
 * Optional Reddit OAuth (M6, build plan: "optional"). Anonymous access is the default and needs no
 * keys. A user may register their own free script app; this interface is where that would plug in.
 * Nothing here holds, reads or ships any credential.
 */
export interface RedditAuth {
  /** A bearer token for `oauth.reddit.com`, or undefined to stay anonymous. */
  accessToken(signal?: AbortSignal): Promise<string | undefined>
}

/** The default: anonymous. */
export const anonymousReddit: RedditAuth = {
  accessToken: () => Promise.resolve(undefined),
}
