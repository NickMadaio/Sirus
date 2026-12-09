/** Where new project folders go unless the person picks another place (the core's default). */
export const DEFAULT_PARENT_LABEL = '~/SIRUS'

/** The home folder a path sits under (/Users/x, /home/x, C:\Users\x), or null. */
export function homeOf(path: string): string | null {
  const match = /^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=[/\\]|$)/.exec(path)
  return match?.[1] ?? null
}

/** The path with its home folder written as ~. */
export function abbreviateHome(path: string): string {
  const home = homeOf(path)
  return home === null ? path : `~${path.slice(home.length)}`
}

/** Keeps the start and the end of long text, with an ellipsis between. */
export function middleEllipsize(text: string, max: number): string {
  if (text.length <= max || max < 5) return text
  const keep = max - 1
  const tail = Math.ceil(keep / 2)
  const head = keep - tail
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`
}

/** A folder as the chat header shows it. The full path belongs in the title attribute. */
export function folderLabel(folder: string, max = 38): string {
  return middleEllipsize(abbreviateHome(folder), max)
}
