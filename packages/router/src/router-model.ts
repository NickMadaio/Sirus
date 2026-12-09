import { z } from 'zod'
import {
  type ChatMessage,
  type ChatRequest,
  type JsonSchemaObject,
  type Think,
  type ModelProvider,
} from '@sirus/contracts'
import type { RequestFeatures } from './features.js'
import type { TableDecision } from './policy.js'
import { ModelRoleSchema, RouterSkillSchema, type RouteDecision } from './types.js'

/** The whole answer the router model gives; nothing else is read from its reply. */
export const RouterAnswerSchema = z.strictObject({
  skill: RouterSkillSchema,
  role: ModelRoleSchema,
  confidence: z.number().min(0).max(1),
})

export type RouterAnswer = z.infer<typeof RouterAnswerSchema>

/** The JSON Schema sent as `ChatRequest.format`, so the runtime constrains the output. */
export const ROUTER_FORMAT: JsonSchemaObject = (() => {
  const schema = z.toJSONSchema(RouterAnswerSchema, { io: 'output' })
  const body = Object.entries(schema).filter(([key]) => key !== '$schema')
  return { ...Object.fromEntries(body), type: 'object' as const }
})()

export const ROUTER_MAX_TOKENS = 64
export const ROUTER_TIMEOUT_MS = 8_000
export const ROUTER_MIN_CONFIDENCE = 0.5
const MAX_REQUEST_CHARS = 1_500

/** A small model that is already loaded, at the context it was loaded with. */
export interface RouterModel {
  readonly provider: ModelProvider
  readonly model: string
  /** The loaded model's own context: any other value would reload it. */
  readonly numCtx: number
  readonly keepAlive?: number
  /** What `think` to send: off by default; `'omit'` for a model that rejects the field. */
  readonly think?: Think | 'omit'
  readonly timeoutMs?: number
  readonly minConfidence?: number
}

const SYSTEM_PROMPT = [
  'You route one user request. Answer with JSON only.',
  'skill: chat (conversation, no tools), code (files, code, shell, git), research (look things up on the web), computer (use apps on this Mac: open, click, type, read the screen).',
  'role: small (short or simple), standard (analysis, writing), large (hard, long, many steps), coder (code), vision (images).',
  'confidence: 0 to 1, how sure you are.',
].join('\n')

function describe(features: RequestFeatures, guess: TableDecision): string {
  const extras = [
    features.gitRepo ? 'The working folder is a git repository.' : '',
    features.attachments.length === 0 ? '' : `Attached: ${features.attachments.join(', ')}.`,
    `A keyword guess says skill ${guess.skill}, role ${guess.role} (${guess.reason}).`,
  ].filter((line) => line !== '')
  return [`Request: ${features.text.slice(0, MAX_REQUEST_CHARS)}`, ...extras].join('\n')
}

export function routerRequest(
  router: RouterModel,
  features: RequestFeatures,
  guess: TableDecision,
): ChatRequest {
  const messages: readonly ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: describe(features, guess) },
  ]
  return {
    model: router.model,
    messages: [...messages],
    format: ROUTER_FORMAT,
    ...(router.think === 'omit' ? {} : { think: router.think ?? false }),
    numCtx: router.numCtx,
    maxTokens: ROUTER_MAX_TOKENS,
    temperature: 0,
    ...(router.keepAlive === undefined ? {} : { keepAlive: router.keepAlive }),
  }
}

async function readReply(request: ChatRequest, router: RouterModel, signal: AbortSignal) {
  let text = ''
  for await (const chunk of router.provider.chat(request, signal)) {
    if (chunk.type === 'content') text += chunk.delta
  }
  return text
}

/**
 * One schema-constrained call to the loaded small model. Returns the validated decision, or
 * `undefined` on any failure (unreachable, slow, not JSON, wrong shape, low confidence), so the
 * caller falls back to the table. Aborting `signal` still returns `undefined`; the caller's own
 * cancellation is noticed by the turn.
 */
export async function askRouterModel(
  router: RouterModel,
  features: RequestFeatures,
  guess: TableDecision,
  signal?: AbortSignal,
): Promise<(RouteDecision & { readonly confidence: number }) | undefined> {
  const timeout = AbortSignal.timeout(router.timeoutMs ?? ROUTER_TIMEOUT_MS)
  const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  try {
    const text = await readReply(routerRequest(router, features, guess), router, combined)
    const answer = RouterAnswerSchema.safeParse(JSON.parse(text))
    if (!answer.success) return undefined
    if (answer.data.confidence < (router.minConfidence ?? ROUTER_MIN_CONFIDENCE)) return undefined
    const { skill, role, confidence } = answer.data
    return { skill, role, confidence, reason: 'the router model chose it' }
  } catch {
    // Unreachable, slow, cancelled or not JSON: the table's answer stands.
    return undefined
  }
}
