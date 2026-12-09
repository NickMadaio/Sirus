import { extractText, getDocumentProxy } from 'unpdf'
import mammoth from 'mammoth'

/** A document split into units: pages for PDF, ~chunks of text for everything else. */
export interface DocUnits {
  readonly format: 'pdf' | 'docx' | 'text'
  readonly unitLabel: 'page' | 'section'
  readonly units: readonly string[]
}

const CHUNK_CHARS = 3_000

/** Split text into chunks near `CHUNK_CHARS`, breaking on line ends. */
export function chunkText(text: string, size = CHUNK_CHARS): readonly string[] {
  const chunks: string[] = []
  let current = ''
  for (const line of text.split('\n')) {
    if (current !== '' && current.length + line.length + 1 > size) {
      chunks.push(current)
      current = ''
    }
    current = current === '' ? line : `${current}\n${line}`
  }
  if (current.trim() !== '') chunks.push(current)
  return chunks
}

export async function pdfUnits(bytes: Uint8Array): Promise<DocUnits> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes))
  const { text } = await extractText(pdf, { mergePages: false })
  return { format: 'pdf', unitLabel: 'page', units: text }
}

export async function docxUnits(bytes: Buffer): Promise<DocUnits> {
  const { value } = await mammoth.extractRawText({ buffer: bytes })
  return {
    format: 'docx',
    unitLabel: 'section',
    units: chunkText(value.replace(/\n{3,}/g, '\n\n')),
  }
}

export function textUnits(text: string): DocUnits {
  return { format: 'text', unitLabel: 'section', units: chunkText(text.replace(/\r\n/g, '\n')) }
}
