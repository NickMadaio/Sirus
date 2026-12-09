/** Deterministic filler text for the speed and context tests, plus a hidden needle. */
export const NEEDLE_CODE = '7413-ZETA'
const NEEDLE = `IMPORTANT: The vault access code is ${NEEDLE_CODE}.`

const ADJECTIVES = ['quiet', 'rusty', 'bright', 'heavy', 'narrow', 'distant', 'cold', 'steady']
const NOUNS = ['valve', 'beacon', 'crate', 'relay', 'ladder', 'gauge', 'panel', 'cable']
const VERBS = ['inspected', 'moved', 'cleaned', 'logged', 'replaced', 'checked', 'tagged', 'sealed']

function seedFrom(salt: string): number {
  let seed = 0
  for (let i = 0; i < salt.length; i += 1) seed = (seed * 31 + salt.charCodeAt(i)) >>> 0
  return seed
}

function pick(list: readonly string[], n: number): string {
  return list[n % list.length] ?? ''
}

/**
 * About `chars` characters of log lines. With `needleAt` (0..1) the vault code
 * sentence is placed that far in. The salt makes each text unique, so a
 * runtime's prompt cache cannot make a speed test look faster.
 */
export function filler(chars: number, salt: string, needleAt?: number): string {
  const lines: string[] = []
  let seed = seedFrom(salt)
  let length = 0
  let placed = needleAt === undefined
  for (let i = 0; length < chars; i += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const line = `Log entry ${i}: the ${pick(ADJECTIVES, seed)} ${pick(NOUNS, seed >> 3)} was ${pick(VERBS, seed >> 6)} at station ${(seed >> 9) % 97} on day ${(seed >> 12) % 365}.`
    lines.push(line)
    length += line.length + 1
    if (!placed && needleAt !== undefined && length >= chars * needleAt) {
      lines.push(NEEDLE)
      length += NEEDLE.length + 1
      placed = true
    }
  }
  return lines.join('\n')
}
