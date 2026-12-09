/**
 * Split decoded text pieces into lines, whatever the chunk boundaries: a line
 * may arrive in several pieces, and one piece may hold several lines. `\r\n`
 * and `\n` both end a line. A final line without a newline is still yielded.
 */
export async function* splitLines(pieces: AsyncIterable<string>): AsyncGenerator<string> {
  let pending = ''
  for await (const piece of pieces) {
    const parts = (pending + piece).split('\n')
    pending = parts.pop() ?? ''
    for (const part of parts) yield part.endsWith('\r') ? part.slice(0, -1) : part
  }
  const rest = pending.endsWith('\r') ? pending.slice(0, -1) : pending
  if (rest !== '') yield rest
}

/** Decode a byte stream to text. Multi-byte characters split across chunks stay intact. */
export async function* decodeText(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  for await (const chunk of bytes) {
    const text = decoder.decode(chunk, { stream: true })
    if (text !== '') yield text
  }
  const tail = decoder.decode()
  if (tail !== '') yield tail
}
