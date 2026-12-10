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

/** Largest line (reply) either side may send, in bytes. Longer lines are a protocol violation. */
export const MAX_HELPER_LINE_BYTES = 16 * 1024 * 1024
/** Cap on the base64 text of one capture; leaves room under the line cap for the JSON around it. */
export const MAX_PNG_BASE64_CHARS = 12_000_000
/** Cap on nodes or OCR boxes in one reply. */
export const MAX_REPLY_ITEMS = 5000

export const SnapshotNodeSchema = z.object({
  role: z.string(),
  frame: FrameSchema,
  depth: z.number().int().nonnegative(),
  /** Present only on actionable nodes; the number the model uses to point at it. */
  n: z.number().int().positive().optional(),
  title: z.string().optional(),
  value: z.string().optional(),
  description: z.string().optional(),
  /** AXRoleDescription, for example "close button". Used to classify clicks. */
  roleDescription: z.string().optional(),
  /** AXSubrole, for example AXSecureTextField on a password field. */
  subrole: z.string().optional(),
  /** Concatenated text of this node's direct children (labels inside a button or link). */
  text: z.string().optional(),
})
export type SnapshotNode = z.infer<typeof SnapshotNodeSchema>

export const OcrBoxSchema = z.object({
  text: z.string(),
  frame: FrameSchema,
  confidence: z.number().min(0).max(1),
})
export type OcrBox = z.infer<typeof OcrBoxSchema>

/**
 * The app the action is meant for. The helper refuses with `app_changed`, without acting,
 * if another app's pid is frontmost when the action would run.
 */
const forPid = { pid: z.number().int().positive().optional() }

/** What `act` can do. `n` is a snapshot node number, never a coordinate the model invents. */
export const ActParamsSchema = z.discriminatedUnion('kind', [
  z
    .strictObject({
      kind: z.literal('click'),
      ...forPid,
      /** Snapshot node number. Give this or `at`. */
      n: z.number().int().positive().optional(),
      /** Screen point, used for OCR boxes that have no accessibility node. */
      at: z.tuple([z.number(), z.number()]).optional(),
    })
    .refine((click) => click.n !== undefined || click.at !== undefined, {
      error: 'a click needs n or at',
    }),
  z.strictObject({ kind: z.literal('focus'), ...forPid, n: z.number().int().positive() }),
  z.strictObject({
    kind: z.literal('type'),
    ...forPid,
    n: z.number().int().positive().optional(),
    text: z.string().max(20_000),
  }),
  z.strictObject({ kind: z.literal('key'), ...forPid, key: z.string().min(1).max(64) }),
  z.strictObject({
    kind: z.literal('scroll'),
    ...forPid,
    n: z.number().int().positive().optional(),
    /** Horizontal wheel delta (CGEvent): negative scrolls right, positive left. */
    dx: z.number().optional(),
    /** Vertical wheel delta (CGEvent): negative scrolls down, positive up. */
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
      /** Snapshot this process. The client always sends the approved app's pid. */
      pid: z.number().int().optional(),
    }),
    result: z.object({
      pid: z.number().int(),
      nodes: z.array(SnapshotNodeSchema).max(MAX_REPLY_ITEMS),
      nodeCount: z.number().int().nonnegative(),
      actionable: z.number().int().nonnegative(),
      visited: z.number().int().nonnegative(),
      truncated: z.boolean(),
      elapsedMs: z.number().nonnegative(),
    }),
  },
  permissions: {
    /**
     * `prompt: true` may raise OS permission dialogs for both. `screen: true` asks for Screen
     * Recording only (that is what lists the helper in System Settings); `accessibility: true`
     * asks for Accessibility only. None is set by default: a bare call only checks.
     */
    params: z.strictObject({
      prompt: z.boolean().optional(),
      screen: z.boolean().optional(),
      accessibility: z.boolean().optional(),
    }),
    result: z.object({
      accessibility: z.boolean(),
      screenRecording: z.boolean(),
      pid: z.number().int().optional(),
      ppid: z.number().int().optional(),
      /** The app macOS holds responsible for the grant, so the UI can name it. */
      responsiblePid: z.number().int().optional(),
    }),
  },
  clipboard_get: { params: EmptyParams, result: z.object({ text: z.string().nullable() }) },
  clipboard_set: {
    params: z.strictObject({ text: z.string().max(200_000) }),
    result: z.object({ ok: z.boolean(), length: z.number().int().nonnegative() }),
  },
  act: {
    /**
     * Errors: `stale_node` when `n` is not in the latest snapshot (each new snapshot
     * invalidates the old numbers).
     */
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
    params: z.strictObject({
      /**
       * Only windows owned by this pid are read; nothing else on screen may be captured or
       * returned. The client always sends the approved app's pid.
       */
      pid: z.number().int(),
      /** Read only the pid's frontmost window, not all of its windows. */
      window: z.boolean().optional(),
      /** Screen points. The helper clamps it to the union frame of the pid's windows. */
      region: FrameSchema.optional(),
    }),
    result: z.object({
      /** The pid whose windows were read; the client discards the reply if it differs. */
      pid: z.number().int(),
      boxes: z.array(OcrBoxSchema).max(MAX_REPLY_ITEMS),
    }),
  },
  capture: {
    params: z.strictObject({
      /** Only windows owned by this pid are captured; never other apps' pixels. */
      pid: z.number().int(),
      /** Capture the pid's frontmost window instead of all of its windows. */
      window: z.boolean().optional(),
      /** Screen points, clamped by the helper to the union frame of the pid's windows. */
      region: FrameSchema.optional(),
      /** Draw the snapshot's node numbers on the image. */
      marks: z.boolean().optional(),
    }),
    result: z.object({
      /** The pid whose windows were captured; the client discards the reply if it differs. */
      pid: z.number().int(),
      pngBase64: z.string().max(MAX_PNG_BASE64_CHARS),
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
