import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { HelperTransport } from './helper-client.js'

/**
 * Start the helper as a child process and speak JSON lines over its stdio.
 * Nothing starts until this is called; the client never spawns anything itself.
 */
export function spawnHelperTransport(path: string, args: readonly string[] = []): HelperTransport {
  const child = spawn(path, [...args], { stdio: ['pipe', 'pipe', 'ignore'] })
  const lineHandlers: ((line: string) => void)[] = []
  const closeHandlers: ((reason?: Error) => void)[] = []
  let ended = false

  const end = (reason?: Error): void => {
    if (ended) return
    ended = true
    for (const handler of closeHandlers) handler(reason)
  }

  createInterface({ input: child.stdout }).on('line', (line) => {
    for (const handler of lineHandlers) handler(line)
  })
  child.on('error', (error) => {
    end(error)
  })
  child.on('exit', (code, signal) => {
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
    },
  }
}
