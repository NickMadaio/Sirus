/** A prompt past either limit is clamped to PROMPT_MAX_LINES lines. */
export const PROMPT_MAX_LINES = 6
export const PROMPT_MAX_CHARS = 480
/** Rough characters per visual line in the bubble, for estimating wraps. */
const CHARS_PER_LINE = 80

/** Estimates visual lines without reading layout: hard breaks plus wrapped long lines. */
function estimateLines(text: string): number {
  return text
    .trimEnd()
    .split('\n')
    .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0)
}

export function isLongPrompt(text: string): boolean {
  return text.length > PROMPT_MAX_CHARS || estimateLines(text) > PROMPT_MAX_LINES
}
