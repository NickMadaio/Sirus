import type { AppRef } from '../deny-list.js'
import { isSecretField, stripSecrets, REDACTED, type StripOptions } from './secrets.js'
import type { Candidate, RawScreen } from './types.js'
import { stripUrl } from './url.js'

/** Below this much text the tree is "too thin" and OCR is worth trying. */
export const THIN_TEXT_CHARS = 80
/** About 400 tokens per screen. */
export const MAX_ITEM_CHARS = 1600

export interface GatherOptions extends StripOptions {
  /** Called only when the accessibility text is too thin. */
  readonly readOcr?: () => Promise<string>
  readonly thinChars?: number
  readonly maxChars?: number
}

/**
 * Scrub the whole text first (so a key block that spans lines, or "password is X", is caught),
 * then split into clean, unique lines.
 */
function cleanLines(texts: readonly string[], options: StripOptions): readonly string[] {
  const scrubbed = stripSecrets(texts.join('\n'), options)
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of scrubbed.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (line === '' || line === REDACTED || seen.has(line)) continue
    seen.add(line)
    result.push(line)
  }
  return result
}

function axLines(screen: RawScreen): readonly string[] {
  return screen.axText
    .filter((item) => !isSecretField(item.role, item.label))
    .map((item) => item.text)
}

/** Gather cheaply (app, title, URL, tree text), OCR only when thin, then apply the rule filter. */
export async function gatherCandidate(
  app: AppRef,
  screen: RawScreen,
  options: GatherOptions = {},
): Promise<Candidate> {
  const thin = options.thinChars ?? THIN_TEXT_CHARS
  const max = options.maxChars ?? MAX_ITEM_CHARS
  const fromTree = cleanLines(axLines(screen), options)
  let usedOcr = false
  let lines = fromTree
  if (fromTree.join(' ').length < thin && options.readOcr !== undefined) {
    const ocr = await options.readOcr().catch(() => '')
    lines = cleanLines([...fromTree, ocr], options)
    usedOcr = ocr.trim() !== ''
  }
  const url = stripUrl(screen.url)
  const title = app.windowTitle === undefined ? undefined : stripSecrets(app.windowTitle, options)
  return {
    bundleId: app.bundleId,
    appName: app.name,
    ...(title === undefined ? {} : { windowTitle: title }),
    ...(url === undefined ? {} : { url }),
    text: lines.join('\n').slice(0, max),
    usedOcr,
  }
}
