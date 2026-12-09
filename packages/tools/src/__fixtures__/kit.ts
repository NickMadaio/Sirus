import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import { createFixedClock, createMemoryTraceSink, type ToolContext } from '@sirus/contracts'
import { createPlatform, type ExecFn, type Platform } from '@sirus/platform'
import { createCheckpointStore, type CheckpointStore } from '../checkpoints.js'
import type { CodingToolDeps } from '../deps.js'

export interface Sandbox {
  readonly root: string
  readonly workspace: string
  readonly appData: string
  readonly checkpoints: CheckpointStore
  readonly deps: (platform?: Platform) => CodingToolDeps
  readonly ctx: (overrides?: Partial<ToolContext> & Record<string, unknown>) => ToolContext
}

/** A fake exec that behaves as if no external program is installed. */
export const noPrograms: ExecFn = () => Promise.reject(new Error('program not available'))

/** Per-test temp folders. Nothing here touches the real home folder or clipboard. */
export function useSandbox(): () => Sandbox {
  let current: Sandbox | undefined
  let root = ''
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'sirus-tools-'))
    const workspace = join(root, 'work')
    const appData = join(root, 'appdata')
    await mkdir(workspace)
    const checkpoints = createCheckpointStore(join(root, 'checkpoints'))
    const baseDeps = (platform?: Platform): CodingToolDeps => ({
      platform:
        platform ??
        createPlatform({ env: { SIRUS_HOME: appData, PATH: process.env.PATH }, exec: noPrograms }),
      checkpoints,
      workspaceRoots: [workspace],
      clock: createFixedClock(Date.UTC(2026, 0, 2, 3, 4, 5)),
    })
    current = {
      root,
      workspace,
      appData,
      checkpoints,
      deps: baseDeps,
      ctx: (overrides = {}) => ({
        signal: new AbortController().signal,
        turnId: 'turn1',
        callId: 'call1',
        cwd: workspace,
        trace: createMemoryTraceSink(),
        ...overrides,
      }),
    }
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })
  return () => {
    if (current === undefined) throw new Error('sandbox not ready')
    return current
  }
}
