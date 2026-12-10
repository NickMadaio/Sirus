import { z } from 'zod'

/** A reply to one command: `result` on success, `error` on failure. */
const ResponseSchema = z.looseObject({
  id: z.number().int(),
  result: z.unknown().optional(),
  error: z.looseObject({ code: z.number().optional(), message: z.string() }).optional(),
  sessionId: z.string().optional(),
})

/** Something the browser announces on its own. */
const EventSchema = z.looseObject({
  method: z.string().min(1),
  params: z.unknown().optional(),
  sessionId: z.string().optional(),
})

export type CdpResponse = z.infer<typeof ResponseSchema>
export type CdpEvent = z.infer<typeof EventSchema>

export type CdpMessage =
  | { readonly kind: 'response'; readonly message: CdpResponse }
  | { readonly kind: 'event'; readonly message: CdpEvent }

/** One line from the browser, or undefined when it is not a message SIRUS understands. */
export function parseCdpMessage(text: string): CdpMessage | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return undefined
  }
  const response = ResponseSchema.safeParse(raw)
  if (response.success) return { kind: 'response', message: response.data }
  const event = EventSchema.safeParse(raw)
  return event.success ? { kind: 'event', message: event.data } : undefined
}

// The replies SIRUS reads. Every field it does not use is left out on purpose.

export const TargetCreatedSchema = z.looseObject({ targetId: z.string().min(1) })

export const NavigateResultSchema = z.looseObject({ errorText: z.string().optional() })

export const HistorySchema = z.looseObject({
  currentIndex: z.number().int(),
  entries: z.array(z.looseObject({ id: z.number().int(), url: z.string() })),
})

const AxValue = z.looseObject({ value: z.unknown().optional() })

export const AxNodeSchema = z.looseObject({
  nodeId: z.string(),
  ignored: z.boolean().optional(),
  role: AxValue.optional(),
  name: AxValue.optional(),
  value: AxValue.optional(),
  properties: z.array(z.looseObject({ name: z.string(), value: AxValue })).optional(),
  childIds: z.array(z.string()).optional(),
  parentId: z.string().optional(),
  backendDOMNodeId: z.number().int().optional(),
})

export const AxTreeSchema = z.looseObject({ nodes: z.array(AxNodeSchema) })

export type AxNode = z.infer<typeof AxNodeSchema>

export const ResolvedNodeSchema = z.looseObject({
  object: z.looseObject({ objectId: z.string().optional() }),
})

/** What `Runtime.callFunctionOn` / `evaluate` return with `returnByValue`. */
export const EvalResultSchema = z.looseObject({
  result: z.looseObject({ value: z.unknown().optional() }),
  exceptionDetails: z.looseObject({ text: z.string().optional() }).optional(),
})

export const RequestPausedSchema = z.looseObject({
  requestId: z.string(),
  request: z.looseObject({ url: z.string(), method: z.string() }),
  resourceType: z.string().optional(),
  frameId: z.string().optional(),
})

export type RequestPaused = z.infer<typeof RequestPausedSchema>

export const AuthRequiredSchema = z.looseObject({
  requestId: z.string(),
  authChallenge: z.looseObject({ source: z.string().optional(), origin: z.string() }),
})

export const NavigationRequestedSchema = z.looseObject({
  frameId: z.string(),
  reason: z.string(),
  url: z.string(),
})

export const BrowserContextSchema = z.looseObject({ browserContextId: z.string().min(1) })

export const AttachedEventSchema = z.looseObject({
  sessionId: z.string().min(1),
  targetInfo: z.looseObject({
    targetId: z.string(),
    type: z.string(),
    browserContextId: z.string().optional(),
  }),
  waitingForDebugger: z.boolean().optional(),
})

export const LifecycleSchema = z.looseObject({ name: z.string(), frameId: z.string().optional() })

export const FrameSchema = z.looseObject({
  frame: z.looseObject({ id: z.string(), url: z.string(), parentId: z.string().optional() }),
})
