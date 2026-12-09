import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { z } from 'zod'
import { defineTool, toolError, toolOk, type ToolContext, type ToolResult } from '@sirus/contracts'
import type { Env, OsInfo } from '@sirus/platform'
import { policyDecisionOf, resolveInCwd } from './context.js'
import { createOutputBuffer } from './output-buffer.js'
import { killTree } from './process-tree.js'

const DEFAULT_TIMEOUT_MS = 120_000
const MAX_TIMEOUT_MS = 600_000
const DEFAULT_MAX_OUTPUT = 30_000

const BASE_ENV_NAMES = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM']
const WINDOWS_ENV_NAMES = ['SystemRoot', 'COMSPEC', 'PATHEXT', 'USERPROFILE', 'TEMP', 'TMP']

export const RunShellInput = z.strictObject({
  command: z.string().min(1).describe('Shell command line'),
  cwd: z.string().optional().describe('Folder to run in; defaults to the working folder'),
  timeoutMs: z.number().int().min(100).max(MAX_TIMEOUT_MS).optional(),
  maxOutputBytes: z.number().int().min(200).max(200_000).optional(),
})

export interface RunShellOptions {
  readonly os: OsInfo
  readonly env: Env
  /** Extra variable names to pass through, on top of PATH, HOME and LANG. */
  readonly extraEnvNames?: readonly string[]
  /**
   * Refuse to run unless the context carries a policy decision that is not `block`. The shared
   * `ToolContext` has no such field yet, so this is off by default.
   */
  readonly requirePolicyDecision?: boolean
}

/** Only whitelisted variables reach the child: no inherited secrets. */
export function buildShellEnv(
  os: OsInfo,
  env: Env,
  extra: readonly string[] = [],
): Record<string, string> {
  const names = [...BASE_ENV_NAMES, ...(os.platform === 'win32' ? WINDOWS_ENV_NAMES : []), ...extra]
  const entries = names.flatMap((name) => {
    const value = env[name]
    return value === undefined ? [] : [[name, value] as const]
  })
  return Object.fromEntries(entries)
}

interface RunData {
  readonly exitCode: number | null
  readonly durationMs: number
}

interface Finished {
  readonly code: number | null
  readonly reason: 'exit' | 'timeout' | 'cancelled' | 'spawn_error'
  readonly output: string
  readonly omittedBytes: number
}

function execute(
  command: string,
  cwd: string,
  timeoutMs: number,
  maxBytes: number,
  ctx: ToolContext,
  options: RunShellOptions,
): Promise<Finished> {
  return new Promise((resolve) => {
    const windows = options.os.platform === 'win32'
    const child = spawn(
      windows ? 'cmd' : '/bin/sh',
      windows ? ['/d', '/s', '/c', command] : ['-c', command],
      {
        cwd,
        env: buildShellEnv(options.os, options.env, options.extraEnvNames),
        detached: !windows,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    )
    const buffer = createOutputBuffer(maxBytes)
    let reason: Finished['reason'] = 'exit'
    const stop = (why: 'timeout' | 'cancelled'): void => {
      reason = why
      killTree(child, options.os.platform)
    }
    const timer = setTimeout(() => {
      stop('timeout')
    }, timeoutMs)
    const onAbort = (): void => {
      stop('cancelled')
    }
    ctx.signal.addEventListener('abort', onAbort, { once: true })
    const done = (code: number | null): void => {
      clearTimeout(timer)
      ctx.signal.removeEventListener('abort', onAbort)
      const { text, omittedBytes } = buffer.render()
      resolve({ code, reason, output: text, omittedBytes })
    }
    child.stdout.on('data', (chunk: Buffer) => {
      buffer.push(chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      buffer.push(chunk)
    })
    child.on('error', (error) => {
      reason = 'spawn_error'
      buffer.push(Buffer.from(error.message))
      done(null)
    })
    child.on('close', done)
  })
}

function gateError(ctx: ToolContext, options: RunShellOptions): ToolResult<never> | undefined {
  if (options.requirePolicyDecision !== true) return undefined
  const decision = policyDecisionOf(ctx)
  if (decision === undefined)
    return toolError('policy_denied', 'run_shell needs a policy decision and none was provided.')
  if (decision.action === 'block')
    return toolError('policy_denied', `Blocked by policy: ${decision.reason}`)
  return undefined
}

function describe(finished: Finished, timeoutMs: number): ToolResult<RunData> | string {
  const body = finished.output === '' ? '(no output)' : finished.output
  if (finished.reason === 'timeout') {
    return toolError('timeout', `Command timed out after ${timeoutMs}ms and was killed.`, {
      content: `Error (timeout): killed after ${timeoutMs}ms.\n${body}`,
      untrusted: true,
    })
  }
  if (finished.reason === 'cancelled')
    return toolError('cancelled', 'Command cancelled.', { untrusted: true })
  return body
}

/**
 * Run a command line. This tool does no safety classification: the policy gate decides before
 * it runs. Output is marked untrusted.
 */
export function createRunShellTool(options: RunShellOptions) {
  return defineTool({
    name: 'run_shell',
    description: 'Run a shell command in the working folder. Returns exit code and output.',
    inputSchema: RunShellInput,
    tier: 'confirm',
    sideEffects: 'local',
    timeoutMs: MAX_TIMEOUT_MS + 5_000,
    async run(input, ctx): Promise<ToolResult<RunData>> {
      const refused = gateError(ctx, options)
      if (refused !== undefined) return refused
      const cwd = resolveInCwd(ctx, input.cwd ?? '.')
      if (
        !(await stat(cwd).then(
          (s) => s.isDirectory(),
          () => false,
        ))
      ) {
        return toolError('validation', `Working folder ${input.cwd ?? '.'} does not exist.`)
      }
      const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
      const started = Date.now()
      const finished = await execute(
        input.command,
        cwd,
        timeoutMs,
        input.maxOutputBytes ?? DEFAULT_MAX_OUTPUT,
        ctx,
        options,
      )
      const summary = describe(finished, timeoutMs)
      if (typeof summary !== 'string') return summary
      const data = { exitCode: finished.code, durationMs: Date.now() - started }
      if (finished.reason === 'spawn_error')
        return toolError('tool_failed', summary, { untrusted: true })
      const content = `exit code: ${String(finished.code)}\n${summary}`
      if (finished.code === 0) return toolOk(content, { untrusted: true, data })
      return {
        ...toolError('tool_failed', `Command exited with code ${String(finished.code)}.`, {
          content,
          untrusted: true,
        }),
        data,
      }
    },
  })
}
