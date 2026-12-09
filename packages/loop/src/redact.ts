const SECRET_KEY = /pass(word|wd)?|secret|token|api[_-]?key|authorization|credential|cookie/i

const REDACTED = '[redacted]'

/** Copy of `value` with the contents of secret-looking keys replaced, for events and traces. */
export function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return (value as unknown[]).map(redactSecrets)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SECRET_KEY.test(key) ? REDACTED : redactSecrets(item),
    ]),
  )
}

/** Redact an arguments object (always an object, so callers get a record back). */
export function redactArguments(args: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return redactSecrets(args) as Record<string, unknown>
}
