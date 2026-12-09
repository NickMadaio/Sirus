/**
 * Turning a control's label into comparable words. Labels come from other apps and can be
 * written to dodge a keyword check (zero-width characters, lookalike letters, full-width forms),
 * so every label is normalised the same way before it is matched.
 */

/** Cyrillic and Greek letters that look like Latin ones. */
const CONFUSABLES: Readonly<Record<string, string>> = {
  а: 'a',
  в: 'b',
  е: 'e',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  с: 'c',
  т: 't',
  у: 'y',
  х: 'x',
  і: 'i',
  ј: 'j',
  ѕ: 's',
  ԁ: 'd',
  ӏ: 'l',
  ь: 'b',
  α: 'a',
  β: 'b',
  ε: 'e',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  η: 'n',
  μ: 'u',
  ω: 'w',
}

/** Lower-case, NFKC, no format characters (zero-width and friends), no accents, no lookalikes. */
export function normalizeLabel(text: string): string {
  const base = text
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
  return Array.from(base, (char) => CONFUSABLES[char] ?? char).join('')
}

/** The words of a label: runs of letters and digits, after normalising. */
export function labelWords(text: string): readonly string[] {
  return normalizeLabel(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '')
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/** Words with no spaces between them (Chinese, Japanese) can only be matched as substrings. */
export function isCjkTerm(term: string): boolean {
  return CJK.test(term)
}

/** The forms of a verb or noun people see on buttons: send, sends, sending, deleted, deletion. */
export function inflections(base: string): readonly string[] {
  const stem = base.endsWith('e') ? base.slice(0, -1) : base
  return [
    base,
    `${base}s`,
    `${base}es`,
    `${base}ing`,
    `${base}ed`,
    `${stem}ing`,
    `${stem}ed`,
    `${stem}ion`,
    `${base}ment`,
    `${base}ments`,
  ]
}

/** Words that look like a sensitive word but are only labels or nouns. Never matched. */
export const NEVER_SENSITIVE: ReadonlySet<string> = new Set([
  'sender',
  'senders',
  'sent',
  'payload',
])
