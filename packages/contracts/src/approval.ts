import { z } from 'zod'
import { SirusError } from './errors.js'
import { parseContract } from './parse.js'
import { PermissionModeSchema } from './permission.js'
import { IdSchema, hasUniqueValues, type Contract } from './primitives.js'

export const RiskSchema = z.enum(['low', 'medium', 'high'])

export type Risk = z.infer<typeof RiskSchema>

/** How long a grant lasts: this call, this chat, or always (revocable in settings). */
export const ApprovalScopeSchema = z.enum(['once', 'chat', 'always'])

export type ApprovalScope = z.infer<typeof ApprovalScopeSchema>

/**
 * Longest diff a card carries. It fits the longest `update_note` content (50,000 characters) with
 * room for the lines it replaces; a longer one is cut by the loop, and the card says so.
 */
export const MAX_DIFF_CHARS = 120_000

export const ApprovalItemSchema = z.strictObject({
  id: IdSchema,
  label: z.string().min(1),
  detail: z.string().optional(),
  /** A unified diff of the change this item would make, when the tool can preview it. */
  diff: z.string().max(MAX_DIFF_CHARS).optional(),
  risk: RiskSchema,
})

/** A permission card for a capability. Each item can be approved on its own. */
export const ApprovalRequestSchema = z
  .strictObject({
    id: IdSchema,
    title: z.string().min(1),
    summary: z.string(),
    items: z.array(ApprovalItemSchema).min(1),
    /** Scopes the card offers; `once` only when absent. */
    options: z.array(ApprovalScopeSchema).min(1).optional(),
    /** The tool call that raised the card, if any. */
    callId: IdSchema.optional(),
    /** The permission modes that would have run every call on this card without asking. */
    runsIn: z.array(PermissionModeSchema).optional(),
  })
  .refine((request) => hasUniqueValues(request.items.map((item) => item.id)), {
    error: 'item ids must be unique',
    path: ['items'],
  })

export type ApprovalRequest = Contract<typeof ApprovalRequestSchema>
export type ApprovalItem = Contract<typeof ApprovalItemSchema>

export const ItemVerdictSchema = z.strictObject({ itemId: IdSchema, approved: z.boolean() })

const DecisionSchema = z.enum(['approve_all', 'deny_all', 'partial'])

interface VerdictShape {
  readonly decision: z.infer<typeof DecisionSchema>
  readonly itemVerdicts: readonly ItemVerdict[]
}

function decisionMatchesItems({ decision, itemVerdicts }: VerdictShape): boolean {
  if (decision === 'approve_all') return itemVerdicts.every((item) => item.approved)
  if (decision === 'deny_all') return itemVerdicts.every((item) => !item.approved)
  return itemVerdicts.some((item) => item.approved)
}

/**
 * The answer to an ApprovalRequest. `source` is always `user`: text from a
 * page, file, screen or tool can never approve anything.
 */
export const ApprovalVerdictSchema = z
  .strictObject({
    requestId: IdSchema,
    decision: DecisionSchema,
    /** Per-item answers. For `partial`, items left out are denied. */
    itemVerdicts: z.array(ItemVerdictSchema),
    scope: ApprovalScopeSchema.optional(),
    /** The user's own words, passed to the model as a fact. */
    note: z.string().optional(),
    source: z.literal('user'),
  })
  .refine((verdict) => hasUniqueValues(verdict.itemVerdicts.map((item) => item.itemId)), {
    error: 'one verdict per item',
    path: ['itemVerdicts'],
  })
  .refine(decisionMatchesItems, {
    error: 'item verdicts contradict the decision',
    path: ['itemVerdicts'],
  })

export type ApprovalVerdict = Contract<typeof ApprovalVerdictSchema>
export type ItemVerdict = Contract<typeof ItemVerdictSchema>

/**
 * The ids of the items a verdict approves, in request order. Fails closed:
 * anything not explicitly approved is denied, and a mismatched verdict throws.
 */
export function resolveApproval(
  request: ApprovalRequest,
  verdict: ApprovalVerdict,
): readonly string[] {
  const checked = parseContract(ApprovalVerdictSchema, verdict, 'approval verdict')
  if (checked.requestId !== request.id) {
    throw new SirusError('validation', `Verdict is for ${checked.requestId}, not ${request.id}`)
  }
  const known = new Set(request.items.map((item) => item.id))
  const stray = checked.itemVerdicts.filter((item) => !known.has(item.itemId))
  if (stray.length > 0) {
    const ids = stray.map((item) => item.itemId).join(', ')
    throw new SirusError('validation', `Verdict names unknown items: ${ids}`)
  }
  if (checked.decision === 'deny_all') return []
  const ids = request.items.map((item) => item.id)
  if (checked.decision === 'approve_all') return ids
  const approved = new Set(checked.itemVerdicts.filter((i) => i.approved).map((i) => i.itemId))
  return ids.filter((id) => approved.has(id))
}

/**
 * The request without the diffs of its items. A card needs its diff live, to show it; what is
 * saved (traces, session logs, task records) never keeps one, because a diff is note text.
 */
export function withoutDiffs(request: ApprovalRequest): ApprovalRequest {
  if (request.items.every((item) => item.diff === undefined)) return request
  return {
    ...request,
    items: request.items.map(
      (item) =>
        Object.fromEntries(Object.entries(item).filter(([key]) => key !== 'diff')) as ApprovalItem,
    ),
  }
}
