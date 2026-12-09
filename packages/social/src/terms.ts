const STOPWORDS = new Set(
  (
    'a an and are as at be but by can do does for from has have how i if in into is it its just ' +
    'me my not of on or our so than that the their them then there these they this to up us was ' +
    'we were what when where which who why will with you your about people saying say think ' +
    'anyone any best vs new use using used get got like one also more most very really'
  ).split(' '),
)

function undouble(word: string): string {
  return /([^aeiouls])\1$/.test(word) ? word.slice(0, -1) : word
}

/** A cheap stem: enough to match "models" with "model" and "running" with "run". */
export function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return undouble(word.slice(0, -3))
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

/** NFKC-normalised, lowercased text. */
function fold(text: string): string {
  return text.normalize('NFKC').toLowerCase()
}

/** Lowercase word tokens, stopwords removed, stemmed. Keeps tokens like "gpt-4" and "c++" readable. */
export function terms(text: string): readonly string[] {
  const words = fold(text).match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*[\p{L}\p{N}+#]|[\p{L}\p{N}]/gu) ?? []
  return words.filter((w) => (w.length > 1 || /\P{ASCII}/u.test(w)) && !STOPWORDS.has(w)).map(stem)
}

/** Every word (stopwords kept), for shingling. */
export function words(text: string): readonly string[] {
  return fold(text).match(/[\p{L}\p{N}]+/gu) ?? []
}

export function jaccard<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): number {
  if (a.size === 0 && b.size === 0) return 0
  let shared = 0
  for (const x of a) if (b.has(x)) shared += 1
  return shared / (a.size + b.size - shared)
}

/** Word shingles of size `n` (a short text gives single words). */
export function shingles(text: string, n = 2): ReadonlySet<string> {
  const w = words(text)
  if (w.length <= n) return new Set(w)
  return new Set(w.slice(0, w.length - n + 1).map((_, i) => w.slice(i, i + n).join(' ')))
}
