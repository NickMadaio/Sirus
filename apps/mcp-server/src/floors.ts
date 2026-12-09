import type { ApprovalItem, ApprovalRequest } from '@sirus/contracts'

/** ORION's floors: what must always come back to the user, never run on its own. */
export const DEFAULT_FLOORS: readonly string[] = ['spend', 'outgoing', 'self_code', 'permission']

const PATTERNS: Readonly<Record<string, RegExp>> = {
  spend: /\b(buy|purchase|pay|payment|checkout|order|subscribe|spend|charge|invoice)\b|[$€£]\s?\d/i,
  outgoing: /\b(send|email|e-mail|post|publish|tweet|upload|share|submit|reply|forward)\b/i,
  self_code: /\b(self[- ]?(modify|code|update|edit)|own (source|code)|sirus'?s? (source|code))\b/i,
  permission: /\b(permissions?|chmod|chown|sudo|grant|privileges?|entitlements?|accessibility)\b/i,
}

/**
 * Floor categories an item belongs to. An item that names its own category (`category`) wins;
 * otherwise its words decide. Best effort: the real guarantee is that nothing is auto-approved.
 */
export function categoriesOf(item: ApprovalItem): readonly string[] {
  const named = (item as { readonly category?: unknown }).category
  if (typeof named === 'string' && named !== '') return [named]
  const text = `${item.label} ${item.detail ?? ''}`
  return Object.entries(PATTERNS)
    .filter(([, pattern]) => pattern.test(text))
    .map(([category]) => category)
}

export interface TaggedItem {
  readonly id: string
  readonly label: string
  readonly detail?: string
  readonly risk: string
  /** The floor categories this item belongs to. */
  readonly floors: readonly string[]
}

/** The items as ORION's card draws them, with the floors each one hits. */
export function tagItems(
  request: ApprovalRequest,
  floors: readonly string[],
): readonly TaggedItem[] {
  return request.items.map((item) => ({
    id: item.id,
    label: item.label,
    ...(item.detail === undefined ? {} : { detail: item.detail }),
    risk: item.risk,
    floors: categoriesOf(item).filter((category) => floors.includes(category)),
  }))
}
