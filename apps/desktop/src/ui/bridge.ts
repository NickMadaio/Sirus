/**
 * The hooks the Tauri shell wires up later. In a plain browser none exist, so
 * every call is optional and quietly does nothing.
 */
export interface SirusBridge {
  readonly config?: { readonly baseUrl: string; readonly token: string }
  readonly hide?: () => void
  readonly startDrag?: () => void
  readonly showChatBar?: () => void
  readonly openHome?: (sessionId?: string) => void
}

declare global {
  interface Window {
    __SIRUS__?: SirusBridge
  }
}

export const bridge = (): SirusBridge => window.__SIRUS__ ?? {}

export function homeUrl(sessionId: string | null, search = window.location.search): string {
  const params = new URLSearchParams(search)
  const keep = new URLSearchParams()
  for (const key of ['mock', 'speed']) {
    const value = params.get(key)
    if (value !== null) keep.set(key, value)
  }
  if (sessionId !== null) keep.set('session', sessionId)
  const query = keep.toString()
  return `index.html${query === '' ? '' : `?${query}`}`
}
