import { z } from 'zod'
import {
  ApprovalScopeSchema,
  IdSchema,
  SirusError,
  type ApprovalRequest,
  type ApprovalVerdict,
  type Question,
} from '@sirus/contracts'

/** What a surface sends to answer the card or question a turn is waiting on. */
export const AnswerPayloadSchema = z.discriminatedUnion('kind', [
  z
    .strictObject({
      kind: z.literal('approval'),
      /** The id of the approval request (`approval.request` event, `request.id`). */
      askId: IdSchema,
      /** A button press. Without it, `text` is read as the user's own words. */
      decision: z.enum(['approve_all', 'deny_all', 'partial']).optional(),
      /** For `partial`: the card item ids that are approved. */
      itemIds: z.array(IdSchema).optional(),
      text: z.string().min(1).optional(),
      scope: ApprovalScopeSchema.optional(),
    })
    .refine((a) => a.decision !== undefined || a.text !== undefined, {
      error: 'an approval answer needs a decision or text',
    }),
  z.strictObject({
    kind: z.literal('question'),
    /** The question id, or the id of a confirmation question the core returned. */
    askId: IdSchema,
    choice: IdSchema.optional(),
    text: z.string().min(1).optional(),
    pickedForMe: z.boolean().optional(),
  }),
])

export type AnswerPayload = z.infer<typeof AnswerPayloadSchema>

/** A reading of free text that came from a model: shown back as a yes/no question first. */
export interface Confirmation {
  readonly askId: string
  readonly question: Question
}

export type AnswerResult =
  | { readonly accepted: true }
  | { readonly accepted: false; readonly reason: 'confirm'; readonly confirmation: Confirmation }
  | {
      readonly accepted: false
      readonly reason: 'unclear' | 'declined'
      readonly message: string
    }

/** A verdict from a button press: items not named are denied. */
export function verdictFromDecision(
  request: ApprovalRequest,
  payload: Extract<AnswerPayload, { kind: 'approval' }>,
): ApprovalVerdict {
  const known = new Set(request.items.map((item) => item.id))
  const named = payload.itemIds ?? []
  const stray = named.filter((id) => !known.has(id))
  if (stray.length > 0) {
    throw new SirusError('validation', `The answer names unknown items: ${stray.join(', ')}`)
  }
  const approvedIds = new Set(
    payload.decision === 'approve_all' ? [...known] : payload.decision === 'partial' ? named : [],
  )
  return verdictFromApproved(request, approvedIds, payload)
}

/** Build a verdict whose decision follows from which items are approved. */
export function verdictFromApproved(
  request: ApprovalRequest,
  approved: ReadonlySet<string>,
  extra: {
    readonly scope?: ApprovalVerdict['scope'] | undefined
    readonly text?: string | undefined
  } = {},
): ApprovalVerdict {
  const itemVerdicts = request.items.map((item) => ({
    itemId: item.id,
    approved: approved.has(item.id),
  }))
  const count = itemVerdicts.filter((item) => item.approved).length
  const decision =
    count === itemVerdicts.length ? 'approve_all' : count === 0 ? 'deny_all' : 'partial'
  return {
    requestId: request.id,
    decision,
    itemVerdicts,
    ...(extra.scope === undefined ? {} : { scope: extra.scope }),
    ...(extra.text === undefined ? {} : { note: extra.text }),
    source: 'user',
  }
}

/** "Approve a.txt, b.txt. Deny c.txt." for the confirmation question. */
export function describeVerdict(request: ApprovalRequest, verdict: ApprovalVerdict): string {
  const approved = new Set(verdict.itemVerdicts.filter((i) => i.approved).map((i) => i.itemId))
  const labels = (yes: boolean): string =>
    request.items
      .filter((item) => approved.has(item.id) === yes)
      .map((item) => item.label)
      .join(', ')
  const allowed = labels(true)
  const denied = labels(false)
  return [
    allowed === '' ? 'Approve nothing.' : `Approve: ${allowed}.`,
    denied === '' ? '' : `Deny: ${denied}.`,
  ]
    .filter((part) => part !== '')
    .join(' ')
}

export function confirmationFor(request: ApprovalRequest, verdict: ApprovalVerdict): Confirmation {
  const askId = `${request.id}.confirm`
  return {
    askId,
    question: {
      id: askId,
      prompt: `I read your reply as: ${describeVerdict(request, verdict)} Is that right?`,
      choices: [
        { id: 'yes', label: 'Yes, do that' },
        { id: 'no', label: 'No, let me answer again' },
      ],
      defaultChoiceId: 'no',
    },
  }
}
