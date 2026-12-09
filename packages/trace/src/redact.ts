import type { TraceRecord } from '@sirus/contracts'

/** What replaces a secret in a written record. */
export const REDACTED = '[REDACTED]'

export interface RedactionRules {
  /** Keys whose values are masked whole. Matched case-insensitively as a substring. */
  readonly keyPatterns: readonly RegExp[]
  /** Secret shapes masked wherever they appear inside a string. */
  readonly valuePatterns: readonly RegExp[]
  /** Exact key names (case-insensitive) masked whole, on top of `keyPatterns`. */
  readonly extraKeys: readonly string[]
  /** Literal strings masked wherever they appear inside a string. */
  readonly extraValues: readonly string[]
}

export const DEFAULT_REDACTION_RULES: RedactionRules = Object.freeze({
  keyPatterns: Object.freeze([
    /token$/i,
    /secret/i,
    /passw(?:or)?d/i,
    /api[-_]?key/i,
    /^authorization$/i,
  ]),
  valuePatterns: Object.freeze([
    /\bsk-[A-Za-z0-9_-]{8,}/g,
    /\bgh[pousr]_[A-Za-z0-9]{8,}/g,
    /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  ]),
  extraKeys: Object.freeze([]),
  extraValues: Object.freeze([]),
})

/** Build rules from the defaults plus extra key names and literal values. */
export function createRedactionRules(
  extra: { readonly keys?: readonly string[]; readonly values?: readonly string[] } = {},
): RedactionRules {
  return Object.freeze({
    ...DEFAULT_REDACTION_RULES,
    extraKeys: Object.freeze([...(extra.keys ?? [])]),
    extraValues: Object.freeze((extra.values ?? []).filter((value) => value.length > 0)),
  })
}

function isSecretKey(key: string, rules: RedactionRules): boolean {
  const lower = key.toLowerCase()
  return (
    rules.extraKeys.some((extra) => extra.toLowerCase() === lower) ||
    rules.keyPatterns.some((pattern) => new RegExp(pattern.source, pattern.flags).test(key))
  )
}

function maskString(text: string, rules: RedactionRules): string {
  const shapes = rules.valuePatterns.reduce(
    (current, pattern) =>
      current.replace(
        new RegExp(
          pattern.source,
          pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
        ),
        REDACTED,
      ),
    text,
  )
  return rules.extraValues.reduce((current, value) => current.split(value).join(REDACTED), shapes)
}

function maskValue(value: unknown, rules: RedactionRules): unknown {
  if (typeof value === 'string') return maskString(value, rules)
  if (Array.isArray(value)) return value.map((item: unknown) => maskValue(item, rules))
  if (value !== null && typeof value === 'object') return maskObject(value, rules)
  return value
}

function maskObject(object: object, rules: RedactionRules): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(object).map(([key, value]) => [
      key,
      isSecretKey(key, rules) ? REDACTED : maskValue(value, rules),
    ]),
  )
}

/** Mask a free value (string, array or object). Pure: the input is never changed. */
export function redactValue(
  value: unknown,
  rules: RedactionRules = DEFAULT_REDACTION_RULES,
): unknown {
  return maskValue(value, rules)
}

/** A copy of `record` with secrets masked in `data`. Pure: the input is never changed. */
export function redact(
  record: TraceRecord,
  rules: RedactionRules = DEFAULT_REDACTION_RULES,
): TraceRecord {
  return { ...record, data: maskObject(record.data, rules) }
}
