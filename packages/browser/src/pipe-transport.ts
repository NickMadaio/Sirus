import type { Readable, Writable } from 'node:stream'
import type { CdpTransport } from './cdp-client.js'

/** Replies longer than this are dropped rather than buffered without end. */
const MAX_MESSAGE_CHARS = 64 * 1024 * 1024

/**
 * Chrome's `--remote-debugging-pipe`: JSON messages, each ended by a NUL byte, on two pipes
 * (we write to its fd 3, it writes to our fd 4). No port is opened, so nothing on the network
 * or this machine can reach the browser's debugging interface.
 */
export function createPipeTransport(input: Writable, output: Readable): CdpTransport {
  let buffer = ''
  let messageListeners: readonly ((text: string) => void)[] = []
  let closeListeners: readonly (() => void)[] = []
  let closed = false

  const finish = (): void => {
    if (closed) return
    closed = true
    for (const listener of closeListeners) listener()
  }

  output.setEncoding('utf8')
  output.on('data', (chunk: string) => {
    buffer += chunk
    let end = buffer.indexOf('\0')
    while (end !== -1) {
      const text = buffer.slice(0, end)
      buffer = buffer.slice(end + 1)
      for (const listener of messageListeners) listener(text)
      end = buffer.indexOf('\0')
    }
    if (buffer.length > MAX_MESSAGE_CHARS) buffer = ''
  })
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
