/** How long the page takes to grow from the button, and to fade when motion is reduced. */
export const OPEN_MS = 260
export const FADE_MS = 160

interface Box {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
}

/** Where the page grew from: the button's box, and the button to give focus back to. */
export interface SettingsOrigin {
  readonly rect: Box
  readonly opener: HTMLElement | null
}

/** Measure a button for the open animation. */
export function originOf(button: Element): SettingsOrigin {
  const box = button.getBoundingClientRect()
  return {
    rect: { top: box.top, left: box.left, width: box.width, height: box.height },
    opener: button instanceof HTMLElement ? button : null,
  }
}

export const FULL_CLIP = 'inset(0px 0px 0px 0px round 0px)'

/** Pure: a clip-path that shows only the button's box inside a window of this size. */
export function clipFor(rect: Box, width: number, height: number): string {
  const top = Math.max(0, Math.round(rect.top))
  const left = Math.max(0, Math.round(rect.left))
  const right = Math.max(0, Math.round(width - rect.left - rect.width))
  const bottom = Math.max(0, Math.round(height - rect.top - rect.height))
  return `inset(${String(top)}px ${String(right)}px ${String(bottom)}px ${String(left)}px round 10px)`
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}
