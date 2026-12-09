import { blocks, decodeEntities, stripTags } from './xml.js'

/**
 * Plain text from a YouTube caption file. Handles the classic format (`<transcript><text start dur>`)
 * and the newer one (`<timedtext format="3"><body><p t d>` with optional `<s>` words).
 */
export function parseTranscript(xml: string): string {
  const pieces: string[] = []
  for (const inner of [...blocks(xml, 'text'), ...blocks(xml, 'p')]) {
    const line = decodeEntities(decodeEntities(stripTags(inner)))
      .replace(/\s+/g, ' ')
      .trim()
    if (line !== '') pieces.push(line)
  }
  return pieces.join(' ')
}
