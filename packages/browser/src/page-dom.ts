import type { z } from 'zod'
import { EvalResultSchema, ResolvedNodeSchema } from './cdp-schemas.js'
import {
  ACTIVE_FUNCTION,
  ActiveSchema,
  CLICK_FUNCTION,
  DESCRIBE_FUNCTION,
  ElementInfoSchema,
  MEASURE_FUNCTION,
  MeasureSchema,
  isSecretField,
  type ElementInfo,
} from './element-info.js'

type Call = (method: string, params?: Record<string, unknown>) => Promise<unknown>
type CallParsed = <S extends z.ZodType>(
  schema: S,
  method: string,
  params?: Record<string, unknown>,
) => Promise<z.output<S>>

export type FocusCheck = { readonly ok: true } | { readonly ok: false; readonly secret: boolean }

/** Work on the elements a snapshot named (e12 and so on) inside one page. */
export interface PageDom {
  /** Run an in-page function on the element; undefined when it is gone or the function threw. */
  onElement(
    ref: string,
    declaration: string,
    args?: readonly unknown[],
  ): Promise<{ readonly value: unknown } | undefined>
  describe(ref: string): Promise<ElementInfo | undefined>
  /** Click it with real mouse events (or through the page when it has no size). */
  press(ref: string): Promise<boolean>
  /** Is the keyboard focus on this element, and is it not a secret field? */
  focusIsOn(ref: string): Promise<FocusCheck>
}

export function createPageDom(
  call: Call,
  callParsed: CallParsed,
  nodeOf: (ref: string) => number | undefined,
): PageDom {
  async function onElement(ref: string, declaration: string, args: readonly unknown[] = []) {
    const backendNodeId = nodeOf(ref)
    if (backendNodeId === undefined) return undefined
    const resolved = await callParsed(ResolvedNodeSchema, 'DOM.resolveNode', {
      backendNodeId,
    }).catch(() => undefined)
    const objectId = resolved?.object.objectId
    if (objectId === undefined) return undefined
    try {
      const out = await callParsed(EvalResultSchema, 'Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: declaration,
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      })
      return out.exceptionDetails === undefined ? { value: out.result.value } : undefined
    } finally {
      await call('Runtime.releaseObject', { objectId }).catch(() => undefined)
    }
  }

  return {
    onElement,
    async describe(ref) {
      const found = await onElement(ref, DESCRIBE_FUNCTION).catch(() => undefined)
      const parsed = ElementInfoSchema.safeParse(found?.value)
      return parsed.success ? parsed.data : undefined
    },
    async press(ref) {
      const found = await onElement(ref, MEASURE_FUNCTION)
      const spot = MeasureSchema.safeParse(found?.value)
      if (!spot.success) return false
      if (spot.data.w <= 0 || spot.data.h <= 0) {
        return (await onElement(ref, CLICK_FUNCTION)) !== undefined
      }
      const at = { x: spot.data.x, y: spot.data.y, button: 'left', clickCount: 1 }
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y })
      await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...at })
      await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at })
      return true
    },
    async focusIsOn(ref) {
      const found = await onElement(ref, ACTIVE_FUNCTION).catch(() => undefined)
      const parsed = ActiveSchema.safeParse(found?.value)
      if (!parsed.success) return { ok: false, secret: false }
      const secret = parsed.data.info !== null && isSecretField(parsed.data.info)
      return parsed.data.same && !secret ? { ok: true } : { ok: false, secret }
    },
  }
}
