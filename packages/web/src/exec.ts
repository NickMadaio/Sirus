import { spawn } from 'node:child_process'
import { SirusError } from '@sirus/contracts'
import type { ExecFn } from './types.js'

const DEFAULT_TIMEOUT_MS = 10_000

/** Default `ExecFn`: spawns the program directly (no shell). Rejects `unsupported` when it is missing. */
export const nodeExec: ExecFn = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    const { input, cwd, env, inheritEnv = true, timeoutMs = DEFAULT_TIMEOUT_MS, signal } = options
    if (signal?.aborted === true) {
      reject(new SirusError('cancelled', `${command} cancelled`))
      return
    }
    const child = spawn(command, [...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
      ...(cwd === undefined ? {} : { cwd }),
      ...(env === undefined ? {} : { env: inheritEnv ? { ...process.env, ...env } : { ...env } }),
    })
    const out: Buffer[] = []
    const err: Buffer[] = []
    let stopped: SirusError | undefined
    const stop = (error: SirusError): void => {
      stopped = error
      child.kill('SIGKILL')
    }
    const timer = setTimeout(() => {
      stop(new SirusError('timeout', `${command} took longer than ${timeoutMs} ms`))
    }, timeoutMs)
    const onAbort = (): void => {
      stop(new SirusError('cancelled', `${command} cancelled`))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    const finish = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.stdin.on('error', () => undefined)
    child.on('error', (error: NodeJS.ErrnoException) => {
      finish()
      const missing = error.code === 'ENOENT'
      reject(
        new SirusError(missing ? 'unsupported' : 'tool_failed', `${command}: ${error.message}`, {
          cause: error,
        }),
      )
    })
    child.on('close', (code) => {
      finish()
      if (stopped !== undefined) reject(stopped)
      else {
        resolve({
          code,
          stdout: Buffer.concat(out).toString('utf8'),
          stderr: Buffer.concat(err).toString('utf8'),
        })
      }
    })
    child.stdin.end(input ?? '')
  })
