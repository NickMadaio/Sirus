/** What an unload asks the user, in plain words. Never names an app: it is whichever one loaded it. */
export const OTHER_APP_UNLOAD_BODY =
  'Loaded by another app. Unloading frees its memory, and that app may need to load it again.'

export const UNLOAD_EVERY_BODY =
  'Some are loaded by another app. Unloading frees their memory, and those apps may need to load them again.'

export interface Point {
  readonly x: number
  readonly y: number
}

export interface UnloadTarget {
  readonly names: readonly string[]
  /** Every one of them was loaded by SIRUS itself, so no question is needed. */
  readonly allOwned: boolean
  /** Several models at once ("Unload every model") rather than one. */
  readonly every?: boolean
  /** Where the question or menu opens. Absent when nothing is asked. */
  readonly at?: Point | undefined
}

const EDGE = 8

/** Pure: a fixed-position `left/top` style that puts a popover at a point and inside the window. */
export function pointStyle(
  at: Point | undefined,
  size: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
): string {
  const { x, y } = at ?? { x: EDGE, y: EDGE }
  const left = Math.max(EDGE, Math.min(x, viewport.width - EDGE - size.width))
  const top = Math.max(EDGE, Math.min(y, viewport.height - EDGE - size.height))
  return `left:${String(left)}px;top:${String(top)}px`
}

/** Pure: where a menu opens for the keyboard (no pointer): the row's bottom-left corner. */
export const keyboardPoint = (box: { readonly left: number; readonly bottom: number }): Point => ({
  x: box.left,
  y: box.bottom,
})

/** The question's title: one model by name, or all of them. */
export const confirmTitle = (target: UnloadTarget): string =>
  target.every === true ? 'Unload every model?' : `Unload ${target.names[0] ?? 'this model'}?`

export const confirmBody = (target: UnloadTarget): string =>
  target.every === true ? UNLOAD_EVERY_BODY : OTHER_APP_UNLOAD_BODY
