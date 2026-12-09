import {
  ApprovalVerdictSchema,
  type ApprovalRequest,
  type ApprovalVerdict,
  type ModelProvider,
} from '@sirus/contracts'
import { plainAnswer, readVerdict, type Reading } from './deterministic.js'
import { readVerdictWithModel } from './model.js'

export interface ParseVerdictInput {
  /** The user's reply in their own words. */
  readonly text: string
  readonly request: ApprovalRequest
  /** Enables the model fallback for replies the word rules cannot read. */
  readonly provider?: ModelProvider
  readonly model?: string
  readonly numCtx?: number
  readonly signal?: AbortSignal
}

export type VerdictParse =
  | {
      readonly status: 'parsed'
      readonly verdict: ApprovalVerdict
      /** True unless it was a plain yes or no: show the reading back before acting on it. */
      readonly needsConfirm: boolean
      readonly source: 'rules' | 'model'
    }
  | { readonly status: 'unclear' }

function toVerdict(
  reading: Reading,
  request: ApprovalRequest,
  text: string,
): ApprovalVerdict | undefined {
  if (reading.kind === 'unclear') return undefined
  const approved = new Set(
    reading.kind === 'all'
      ? request.items.map((i) => i.id)
      : reading.kind === 'some'
        ? reading.approved
        : [],
  )
  const candidate = {
    requestId: request.id,
    decision:
      reading.kind === 'all' ? 'approve_all' : reading.kind === 'none' ? 'deny_all' : 'partial',
    itemVerdicts: request.items.map((item) => ({
      itemId: item.id,
      approved: approved.has(item.id),
    })),
    note: text,
    source: 'user',
  }
  const checked = ApprovalVerdictSchema.safeParse(candidate)
  return checked.success ? checked.data : undefined
}

/**
 * Turn a free-text reply ("no, only these two") into per-item verdicts. Word rules go first; the
 * model is asked only if they cannot tell and a provider was given. Model readings always set
 * `needsConfirm`. Replies that are not a plain yes or no also set it, so the caller shows the
 * reading back before anything runs.
 */
export async function parseVerdictText(input: ParseVerdictInput): Promise<VerdictParse> {
  const { text, request } = input
  const rules = readVerdict(text, request)
  const fromRules = toVerdict(rules, request, text)
  if (fromRules) {
    const needsConfirm = plainAnswer(text) === undefined
    return { status: 'parsed', verdict: fromRules, needsConfirm, source: 'rules' }
  }
  if (input.provider === undefined || input.model === undefined) return { status: 'unclear' }
  const reading = await readVerdictWithModel(text, request, {
    provider: input.provider,
    model: input.model,
    numCtx: input.numCtx ?? 4096,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  })
  const verdict = toVerdict(reading, request, text)
  return verdict
    ? { status: 'parsed', verdict, needsConfirm: true, source: 'model' }
    : { status: 'unclear' }
}
