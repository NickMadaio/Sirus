import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import type { HelperTransport } from './helper-client.js'
import { MAX_HELPER_LINE_BYTES } from './helper-protocol.js'

/**
 * Start the helper as a child process and speak JSON lines over its stdio.
 * Nothing starts until this is called; the client never spawns anything itself.
 * A line longer than the protocol allows ends the channel and stops the child.
 */
export interface SpawnTransportOptions {
  /** How long a child may ignore SIGTERM before it is killed outright. Default 2000. */
  readonly killAfterMs?: number
}

export function spawnHelperTransport(
  path: string,
  args: readonly string[] = [],
  options: SpawnTransportOptions = {},
): HelperTransport {
  const killAfterMs = options.killAfterMs ?? 2000
  const child = spawn(path, [...args], { stdio: ['pipe', 'pipe', 'ignore'] })
  const lineHandlers: ((line: string) => void)[] = []
  const closeHandlers: ((reason?: Error) => void)[] = []
  const decoder = new StringDecoder('utf8')
  let partial = ''
  let ended = false

  const end = (reason?: Error): void => {
    if (ended) return
    ended = true
    for (const handler of closeHandlers) handler(reason)
  }

  const tooLarge = (): void => {
    end(new Error('the helper sent a line that is too large'))
    child.kill()
  }

  const take = (text: string): void => {
    const pieces = (partial + text).split('\n')
    partial = pieces.pop() ?? ''
    for (const piece of pieces) {
      if (ended) return
      if (piece.length > MAX_HELPER_LINE_BYTES) {
        tooLarge()
        return
      }
      for (const handler of lineHandlers) handler(piece.replace(/\r$/, ''))
    }
    if (partial.length > MAX_HELPER_LINE_BYTES) tooLarge()
  }

  child.stdout.on('data', (chunk: Buffer) => {
    take(decoder.write(chunk))
  })
  child.stdout.on('end', () => {
    if (partial !== '' && !ended) take('\n')
  })
  child.on('error', (error) => {
    end(error)
  })
  // `close`, not `exit`: it fires after stdout is drained, so no final reply is lost.
  child.on('close', (code, signal) => {
    end(new Error(`the helper exited (${signal ?? `code ${String(code)}`})`))
  })
  child.stdin.on('error', (error) => {
    end(error)
  })

  return {
    send(line) {
      if (ended) throw new Error('the helper is not running')
      child.stdin.write(`${line}\n`)
    },
    onLine(handler) {
      lineHandlers.push(handler)
    },
    onClose(handler) {
      closeHandlers.push(handler)
    },
    close() {
      child.stdin.end()
      child.kill()
      // A child that ignores SIGTERM must not outlive its caller.
      const timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      }, killAfterMs)
      timer.unref()
      child.once('close', () => {
        clearTimeout(timer)
      })
    },
  }
}
