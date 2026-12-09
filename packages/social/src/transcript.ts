import { decodeEntities } from './xml.js'

/**
 * Plain text from a YouTube caption file. Handles the classic format (`<transcript><text start dur>`)
 * and the newer one (`<timedtext format="3"><body><p t d>` with optional `<s>` words).
 */
export function parseTranscript(xml: string): string {
  const pieces: string[] = []
  for (const match of xml.matchAll(/<(text|p)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const inner = (match[2] ?? '').replace(/<[^>]*>/g, '')
    const line = decodeEntities(decodeEntities(inner)).replace(/\s+/g, ' ').trim()
    if (line !== '') pieces.push(line)
  }
  return pieces.join(' ')
}
