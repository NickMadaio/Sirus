export const REDACTED = '[redacted]'

export interface StripOptions {
  /** Also hide email addresses. On by default. */
  readonly redactEmails?: boolean
}

const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g
const ASSIGNMENT =
  /\b(api[_-]?key|secret|token|password|passwd|pwd|passphrase|auth)\b(\s*[:=]\s*|\s+is\s+)(?:"[^"\n]*"|'[^'\n]*'|\S+)/gi
const TOKEN_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
]
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g
const CARD_CANDIDATE = /\b(?:\d[ -]?){13,19}\b/g
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const LONG_TOKEN = /\b[A-Za-z0-9+_-]{40,}\b/g

function passesLuhn(digits: string): boolean {
  let sum = 0
  for (let index = 0; index < digits.length; index += 1) {
    let digit = Number(digits[digits.length - 1 - index])
    if (index % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

function redactCards(text: string): string {
  return text.replace(CARD_CANDIDATE, (match) => {
    const digits = match.replace(/\D/g, '')
    return digits.length >= 13 && digits.length <= 19 && passesLuhn(digits) ? REDACTED : match
  })
}

/** A long run of letters and digits that mixes both is almost certainly a key, not a word. */
function redactLongTokens(text: string): string {
  return text.replace(LONG_TOKEN, (match) =>
    /[A-Za-z]/.test(match) && /\d/.test(match) ? REDACTED : match,
  )
}

/** Remove API keys, tokens, passwords, card numbers and (by default) emails from text. */
export function stripSecrets(text: string, options: StripOptions = {}): string {
  const withoutBlocks = text.replace(PRIVATE_KEY_BLOCK, REDACTED)
  const withoutAssignments = withoutBlocks.replace(ASSIGNMENT, `$1$2${REDACTED}`)
  const withoutTokens = TOKEN_PATTERNS.reduce(
    (acc, pattern) => acc.replace(pattern, REDACTED),
    withoutAssignments,
  )
  const cleaned = redactLongTokens(redactCards(withoutTokens.replace(SSN, REDACTED)))
  return options.redactEmails === false ? cleaned : cleaned.replace(EMAIL, REDACTED)
}

const SECRET_FIELD = /pass(word|code|phrase)|\bpin\b|secret|\bcvv\b|\bcvc\b|security code/i

/** True for password-style fields, whose contents must never be read. */
export function isSecretField(role: string | undefined, label: string | undefined): boolean {
  if (role !== undefined && /secure/i.test(role)) return true
  return label !== undefined && SECRET_FIELD.test(label)
}
