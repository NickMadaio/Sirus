import { z } from 'zod'

/**
 * The native helper speaks one JSON object per line. A request is
 * `{"id","method","params"}`; the reply is `{"id","result"}` or
 * `{"id","error":{"code","message"}}`. Every method's params and result are
 * schemas here, so the client rejects anything the helper gets wrong.
 */

/** `[x, y, width, height]` in screen points. */
export const FrameSchema = z.tuple([z.number(), z.number(), z.number(), z.number()])
export type Frame = z.infer<typeof FrameSchema>

const EmptyParams = z.strictObject({})

export const SnapshotNodeSchema = z.object({
  role: z.string(),
  frame: FrameSchema,
  depth: z.number().int().nonnegative(),
  /** Present only on actionable nodes; the number the model uses to point at it. */
  n: z.number().int().positive().optional(),
  title: z.string().optional(),
  value: z.string().optional(),
  description: z.string().optional(),
})
export type SnapshotNode = z.infer<typeof SnapshotNodeSchema>

export const OcrBoxSchema = z.object({
  text: z.string(),
  frame: FrameSchema,
  confidence: z.number().min(0).max(1),
})
export type OcrBox = z.infer<typeof OcrBoxSchema>

/** What `act` can do. `n` is a snapshot node number, never a coordinate the model invents. */
export const ActParamsSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('click'),
    n: z.number().int().positive().optional(),
    /** Screen point, used for OCR boxes that have no accessibility node. */
    at: z.tuple([z.number(), z.number()]).optional(),
  }),
  z.strictObject({ kind: z.literal('focus'), n: z.number().int().positive() }),
  z.strictObject({
    kind: z.literal('type'),
    n: z.number().int().positive().optional(),
    text: z.string().max(20_000),
  }),
  z.strictObject({ kind: z.literal('key'), key: z.string().min(1).max(64) }),
  z.strictObject({
    kind: z.literal('scroll'),
    n: z.number().int().positive().optional(),
    dx: z.number().optional(),
    dy: z.number().optional(),
  }),
])
export type ActParams = z.infer<typeof ActParamsSchema>

export const HELPER_METHODS = {
  ping: { params: EmptyParams, result: z.object({ pong: z.literal(true) }) },
  frontmost: {
    params: EmptyParams,
    result: z.object({ name: z.string(), bundleId: z.string(), pid: z.number().int() }),
  },
  window_title: {
    params: EmptyParams,
    result: z.object({ app: z.string(), title: z.string().nullable() }),
  },
  snapshot: {
    params: z.strictObject({
      maxNodes: z.number().int().positive().max(2000).optional(),
      pid: z.number().int().optional(),
    }),
    result: z.object({
      pid: z.number().int(),
      nodes: z.array(SnapshotNodeSchema),
      nodeCount: z.number().int().nonnegative(),
      actionable: z.number().int().nonnegative(),
      visited: z.number().int().nonnegative(),
      truncated: z.boolean(),
      elapsedMs: z.number().nonnegative(),
    }),
  },
  permissions: {
    params: EmptyParams,
    result: z.object({
      accessibility: z.boolean(),
      screenRecording: z.boolean(),
      pid: z.number().int().optional(),
      ppid: z.number().int().optional(),
    }),
  },
  clipboard_get: { params: EmptyParams, result: z.object({ text: z.string().nullable() }) },
  clipboard_set: {
    params: z.strictObject({ text: z.string().max(200_000) }),
    result: z.object({ ok: z.boolean(), length: z.number().int().nonnegative() }),
  },
  act: {
    params: ActParamsSchema,
    result: z.object({ ok: z.boolean(), message: z.string().optional() }),
  },
  open_app: {
    params: z.strictObject({
      bundleId: z.string().min(1).optional(),
      name: z.string().min(1).optional(),
    }),
    result: z.object({ ok: z.boolean(), bundleId: z.string().optional() }),
  },
  open_url: {
    params: z.strictObject({ url: z.string().min(1) }),
    result: z.object({ ok: z.boolean() }),
  },
  ocr: {
    params: z.strictObject({ region: FrameSchema.optional() }),
    result: z.object({ boxes: z.array(OcrBoxSchema) }),
  },
  capture: {
    params: z.strictObject({
      /** Capture the frontmost window instead of the whole screen. */
      window: z.boolean().optional(),
      region: FrameSchema.optional(),
      /** Draw the snapshot's node numbers on the image. */
      marks: z.boolean().optional(),
    }),
    result: z.object({
      pngBase64: z.string(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
  },
} as const

export type HelperMethod = keyof typeof HELPER_METHODS
export const HELPER_METHOD_NAMES = Object.keys(HELPER_METHODS) as readonly HelperMethod[]

export type HelperParams<M extends HelperMethod> = z.input<(typeof HELPER_METHODS)[M]['params']>
export type HelperResult<M extends HelperMethod> = z.output<(typeof HELPER_METHODS)[M]['result']>

export const HelperRequestSchema = z.strictObject({
  id: z.number().int(),
  method: z.string(),
  params: z.unknown(),
})

/** One reply line. `id` is null when the helper could not tell which request failed. */
export const HelperResponseSchema = z.object({
  id: z.union([z.number().int(), z.null()]).optional(),
  result: z.unknown().optional(),
  error: z.object({ code: z.string(), message: z.string() }).optional(),
})
export type HelperResponse = z.infer<typeof HelperResponseSchema>
