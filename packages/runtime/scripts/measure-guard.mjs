// The safety checks of measure-latency.mjs, kept apart so they can be tested.

const UNIT_SECONDS = { ns: 1e-9, us: 1e-6, µs: 1e-6, ms: 1e-3, s: 1, m: 60, h: 3600 }

/**
 * Ollama's keep_alive as seconds: a number of seconds, a string of digits (also seconds), or a Go
 * duration such as "5m", "1h30m" or "0ms". A negative value means "never unload" (infinity).
 * Returns undefined for anything that cannot be read, which callers must treat as unsafe.
 */
export function keepAliveSeconds(value) {
  if (typeof value === 'number')
    return Number.isFinite(value) ? (value < 0 ? Infinity : value) : undefined
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (/^-?\d+(\.\d+)?$/.test(text)) {
    const seconds = Number(text)
    return seconds < 0 ? Infinity : seconds
  }
  const negative = text.startsWith('-')
  const body = negative ? text.slice(1) : text
  if (!/^(\d+(\.\d+)?(ns|us|µs|ms|s|m|h))+$/.test(body)) return undefined
  const seconds = [...body.matchAll(/(\d+(?:\.\d+)?)(ns|us|µs|ms|s|m|h)/g)].reduce(
    (sum, [, amount, unit]) => sum + Number(amount) * UNIT_SECONDS[unit],
    0,
  )
  return negative ? Infinity : seconds
}

/** Whether `url` is on one of the allowed origins. Anything else is refused (fail closed). */
export function originAllowed(url, allowedOrigins) {
  try {
    return allowedOrigins.has(new URL(url).origin)
  } catch {
    return false
  }
}

/**
 * Why a /api/chat body must not be sent, or undefined if it may. The model must be the named one,
 * at exactly the loaded context, and keep_alive must be set and last at least until the loaded
 * model would expire anyway (an omitted one would reset another app's model to the default).
 */
export function chatProblem(body, { model, ctx, remainingSeconds }) {
  if (body.model !== model) return `model is ${String(body.model)}, not ${model}`
  if (body.options?.num_ctx !== ctx)
    return `num_ctx is ${String(body.options?.num_ctx)}, not ${ctx}`
  if (body.keep_alive === undefined) return 'keep_alive is omitted'
  const seconds = keepAliveSeconds(body.keep_alive)
  if (seconds === undefined) return `keep_alive ${String(body.keep_alive)} cannot be read`
  if (seconds <= 0) return `keep_alive ${String(body.keep_alive)} would unload the model`
  if (seconds + 1 < remainingSeconds) {
    return `keep_alive ${String(body.keep_alive)} is shorter than the ${Math.round(remainingSeconds)}s the model has left`
  }
  return undefined
}
