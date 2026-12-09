const THINK_BLOCK = /<think>[\s\S]*?<\/think>/g
const DANGLING_THINK = /^[\s\S]*?<\/think>/
const WHOLE_FENCE = /^```[\w-]*[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/

/** Remove `<think>` blocks, and a leading unclosed thought that ends in `</think>`. */
export function stripThinkTags(text: string): string {
  return text.replace(THINK_BLOCK, '').replace(DANGLING_THINK, '').trim()
}

/** Unwrap text that is entirely one code fence; anything else is returned trimmed. */
export function stripCodeFence(text: string): string {
  const trimmed = text.trim()
  const match = WHOLE_FENCE.exec(trimmed)
  return match?.[1] === undefined ? trimmed : match[1].trim()
}
