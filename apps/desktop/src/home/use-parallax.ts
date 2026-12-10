import { useEffect } from 'preact/hooks'

export interface Offset {
  readonly px: number
  readonly py: number
}

/** The pointer's place in a box as -0.5 to 0.5 on each axis. */
export function parallaxOffset(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): Offset {
  if (rect.width <= 0 || rect.height <= 0) return { px: 0, py: 0 }
  const clamp = (value: number): number => Math.min(0.5, Math.max(-0.5, value))
  return {
    px: clamp((clientX - rect.left) / rect.width - 0.5),
    py: clamp((clientY - rect.top) / rect.height - 0.5),
  }
}

/** True when the system or the Motion setting asks for no movement. */
export function motionReduced(doc: Document = document, win: Window = window): boolean {
  if (doc.documentElement.hasAttribute('data-reduce-motion')) return true
  return (
    typeof win.matchMedia === 'function' &&
    win.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/**
 * Pointer parallax for the star field: while the pointer moves over the element, `--px` and `--py`
 * go on the root, where the field layers read them. Throttled to one write per frame, off under
 * reduced motion, and cleared when the element goes away.
 */
export function useParallax(target: { readonly current: HTMLElement | null }): void {
  useEffect(() => {
    const element = target.current
    if (element === null) return undefined
    const root = document.documentElement
    let frame = 0
    const onMove = (event: PointerEvent): void => {
      if (frame !== 0 || motionReduced()) return
      const { clientX, clientY } = event
      frame = requestAnimationFrame(() => {
        frame = 0
        const { px, py } = parallaxOffset(clientX, clientY, element.getBoundingClientRect())
        root.style.setProperty('--px', px.toFixed(3))
        root.style.setProperty('--py', py.toFixed(3))
      })
    }
    element.addEventListener('pointermove', onMove)
    return () => {
      element.removeEventListener('pointermove', onMove)
      if (frame !== 0) cancelAnimationFrame(frame)
      root.style.removeProperty('--px')
      root.style.removeProperty('--py')
    }
  }, [target])
}
