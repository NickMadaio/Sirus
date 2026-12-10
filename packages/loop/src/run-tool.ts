import {
  SirusError,
  toSirusError,
  toolError,
  type ToolContext,
  type ToolDefinition,
  type ToolResult,
  type TraceSink,
} from '@sirus/contracts'

export const DEFAULT_TOOL_TIMEOUT_MS = 60_000

export interface ToolRun {
  readonly result: ToolResult
  readonly status: 'ok' | 'error' | 'cancelled'
}

export interface RunToolOptions {
  readonly tool: ToolDefinition
  readonly input: unknown
  readonly callId: string
  readonly turnId: string
  readonly cwd: string
  readonly trace: TraceSink
  readonly signal: AbortSignal
  readonly defaultTimeoutMs?: number
  /** Passed on as `ctx.policy` and `ctx.approvedItems`. */
  readonly policy?: ToolContext['policy']
  readonly approvedItems?: readonly string[]
}

/** Rejects when `signal` aborts, so a tool that ignores its signal is still cut off. */
function abortion(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const fail = (): void => {
      reject(
        signal.reason instanceof Error ? signal.reason : new SirusError('cancelled', 'Cancelled'),
      )
    }
    if (signal.aborted) fail()
    else signal.addEventListener('abort', fail, { once: true })
  })
}

/** A timeout that can be paused while the user is being asked, and resumes with what was left. */
interface PausableTimer {
  pause(): () => void
  clear(): void
}

function pausableTimer(ms: number, onFire: () => void): PausableTimer {
  let left = ms
  let startedAt = Date.now()
  let paused = 0
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(onFire, left)
  return {
    pause() {
      let resumed = false
      if (paused === 0) {
        clearTimeout(timer)
        timer = undefined
        left = Math.max(0, left - (Date.now() - startedAt))
      }
      paused += 1
      return () => {
        if (resumed) return
        resumed = true
        paused -= 1
        if (paused === 0) {
          startedAt = Date.now()
          timer = setTimeout(onFire, left)
        }
      }
    },
    clear() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}

async function guarded(
  options: RunToolOptions,
  signal: AbortSignal,
  pauseTimeout: () => () => void,
): Promise<ToolResult> {
  const ctx: ToolContext = {
    signal,
    turnId: options.turnId,
    callId: options.callId,
    cwd: options.cwd,
    trace: options.trace,
    pauseTimeout,
    ...(options.policy === undefined ? {} : { policy: options.policy }),
    ...(options.approvedItems === undefined ? {} : { approvedItems: options.approvedItems }),
  }
  return Promise.race([options.tool.run(options.input, ctx), abortion(signal)])
}

function failure(error: unknown, timedOut: boolean, name: string): ToolRun {
  if (timedOut) {
    return {
      status: 'error',
      result: toolError('timeout', `${name} took too long and was stopped`),
    }
  }
  const sirus = toSirusError(error, 'tool_failed')
  if (sirus.code === 'cancelled') {
    return { status: 'cancelled', result: toolError('cancelled', `${name} was cancelled`) }
  }
  return { status: 'error', result: toolError(sirus.code, sirus.message) }
}

/**
 * Run one tool under a timeout combined with the turn's signal. A tool that
 * throws, times out or is cancelled becomes an error result; the turn goes on.
 */
export async function runTool(options: RunToolOptions): Promise<ToolRun> {
  const name = options.tool.spec.name
  const timeoutMs = options.tool.timeoutMs ?? options.defaultTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS
  const timeout = new AbortController()
  const timer = pausableTimer(timeoutMs, () => {
    timeout.abort(new SirusError('timeout', `${name} timed out after ${String(timeoutMs)} ms`))
  })
  try {
    const result = await guarded(options, AbortSignal.any([options.signal, timeout.signal]), () =>
      timer.pause(),
    )
    return { result, status: result.ok ? 'ok' : 'error' }
  } catch (error) {
    return failure(error, timeout.signal.aborted && !options.signal.aborted, name)
  } finally {
    timer.clear()
  }
}
