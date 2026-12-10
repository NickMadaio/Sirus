import { freemem, homedir, totalmem } from 'node:os'
import { createInterface } from 'node:readline'
import { randomIdGen, systemClock } from '@sirus/contracts'
import { runTurn } from '@sirus/loop'
import { probeModel } from '@sirus/models'
import { nodeExec } from '@sirus/platform'
import { createDemoRegistry } from './demo-tools.js'
import { createProviderFor } from './config.js'
import type { CliEnv } from './env.js'
import { createLineQueue, type LineQueue, type LineReader } from './line-queue.js'

/** Stdin as a line reader that only starts listening when something first asks for a line. */
function createStdinLines(): LineReader {
  let started: { readonly queue: LineQueue; readonly close: () => void } | undefined
  const start = (): LineQueue => {
    const queue = createLineQueue()
    const rl = createInterface({ input: process.stdin, terminal: false })
    rl.on('line', (line) => {
      queue.push(line)
    })
    rl.on('close', () => {
      queue.end()
    })
    started = {
      queue,
      close: () => {
        rl.close()
      },
    }
    return queue
  }
  return {
    read: (signal) => (started?.queue ?? start()).read(signal),
    close: () => {
      started?.close()
    },
  }
}

/** The real machine: process env, stdin, Ctrl+C, `fetch`, the system clock. */
export function createProcessEnv(): CliEnv {
  return {
    vars: process.env,
    platform: process.platform,
    arch: process.arch,
    homeDir: homedir(),
    cwd: process.cwd(),
    isTty: process.stdout.isTTY,
    totalMemBytes: totalmem(),
    freeMemBytes: freemem,
    fetch: (url, init) => fetch(url, init),
    clock: systemClock,
    idGen: randomIdGen,
    lines: createStdinLines(),
    interrupts: {
      subscribe: (handler) => {
        process.on('SIGINT', handler)
        return () => process.off('SIGINT', handler)
      },
    },
    createProvider: createProviderFor,
    probe: probeModel,
    runTurn,
    createTools: createDemoRegistry,
    exec: nodeExec,
  }
}
