import type { Readable, Writable } from 'node:stream'
import type { CdpTransport } from './cdp-client.js'

/** Replies longer than this are dropped rather than buffered without end. */
export const MAX_MESSAGE_CHARS = 64 * 1024 * 1024

/**
 * Collects the pieces of one message. Each new chunk is scanned once for NUL, so a long message
 * that arrives in many pieces costs time in proportion to its length, not its length squared.
 */
function createSplitter(maxChars: number, emit: (text: string) => void) {
  let pieces: readonly string[] = []
  let size = 0
  /** True while the rest of an oversized message is being thrown away. */
  let skipping = false

  const keep = (text: string): void => {
    if (skipping || text === '') return
    if (size + text.length > maxChars) {
      pieces = []
      size = 0
      skipping = true
      return
    }
    pieces = [...pieces, text]
    size += text.length
  }

  return (chunk: string): void => {
    let start = 0
    let end = chunk.indexOf('\0', start)
    while (end !== -1) {
      keep(chunk.slice(start, end))
      const done = skipping ? undefined : pieces.join('')
      pieces = []
      size = 0
      skipping = false
      if (done !== undefined) emit(done)
      start = end + 1
      end = chunk.indexOf('\0', start)
    }
    keep(chunk.slice(start))
  }
}

/**
 * Chrome's `--remote-debugging-pipe`: JSON messages, each ended by a NUL byte, on two pipes
 * (we write to its fd 3, it writes to our fd 4). No port is opened, so nothing on the network
 * or this machine can reach the browser's debugging interface.
 */
export function createPipeTransport(
  input: Writable,
  output: Readable,
  maxChars: number = MAX_MESSAGE_CHARS,
): CdpTransport {
  let messageListeners: readonly ((text: string) => void)[] = []
  let closeListeners: readonly (() => void)[] = []
  let closed = false

  const finish = (): void => {
    if (closed) return
    closed = true
    for (const listener of closeListeners) listener()
  }

  const split = createSplitter(maxChars, (text) => {
    for (const listener of messageListeners) listener(text)
  })
  output.setEncoding('utf8')
  output.on('data', split)
  output.on('close', finish)
  output.on('error', finish)
  input.on('error', finish)

  return {
    send(text) {
      if (!closed) input.write(`${text}\0`)
    },
    onMessage(listener) {
      messageListeners = [...messageListeners, listener]
    },
    onClose(listener) {
      closeListeners = [...closeListeners, listener]
    },
    close() {
      input.end()
      finish()
    },
  }
}
