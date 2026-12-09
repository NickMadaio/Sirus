/** A real MCP server and the reference client joined by an in-memory pipe. Tests only. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InMemoryTransport } from '@modelcontextprotocol/client'
import type { ApprovalRequest } from '@sirus/contracts'
import {
  connectSirus,
  type ApprovalHandler,
  type SirusConnection,
} from '../client/reference-client.js'
import { silentLogger } from '../logger.js'
import { serveSirus } from '../server.js'
import { createTaskEngine, type TaskEngine } from '../task-engine.js'
import { createFileTaskStore } from '../task-store.js'
import {
  createScriptedCore,
  type Script,
  type ScriptedCore,
  type ScriptedCoreOptions,
} from './scripted-core.js'

export interface Harness {
  readonly core: ScriptedCore
  readonly engine: TaskEngine
  readonly connection: SirusConnection
  readonly dataDir: string
  readonly progress: readonly string[]
  /** Close the client, then the server, and remove the data folder unless told to keep it. */
  close(options?: { readonly keepData?: boolean }): Promise<void>
}

export interface HarnessOptions extends ScriptedCoreOptions {
  readonly dataDir?: string
  readonly core?: ScriptedCore
  readonly floors?: readonly string[]
  readonly tasksExtension?: boolean
  readonly onApproval?: ApprovalHandler
}

export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), 'sirus-mcp-')))
  const core = options.core ?? createScriptedCore(options)
  const engine = createTaskEngine({
    core,
    store: createFileTaskStore(dataDir),
    logger: silentLogger,
  })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  serveSirus({
    core,
    engine,
    logger: silentLogger,
    transport: serverSide,
    ...(options.floors === undefined ? {} : { floors: options.floors }),
  })
  let progress: readonly string[] = []
  const connection = await connectSirus({
    transport: clientSide,
    tasksExtension: options.tasksExtension === true,
    onApproval: options.onApproval ?? (() => ({ decision: 'deny_all' })),
    onProgress: (line) => {
      progress = [...progress, line]
    },
  })
  return {
    core,
    engine,
    connection,
    dataDir,
    get progress() {
      return progress
    },
    async close(closeOptions) {
      await connection.close()
      await engine.cancelAll()
      if (closeOptions?.keepData !== true) await rm(dataDir, { recursive: true, force: true })
    },
  }
}

export const THREE_ITEMS: ApprovalRequest = {
  id: 'card-1',
  title: 'Apply three changes',
  summary: 'SIRUS wants to change files and push.',
  items: [
    { id: 'write', label: 'Write report.md', risk: 'low' },
    { id: 'delete', label: 'Delete old-build/', risk: 'high' },
    { id: 'push', label: 'Run git push origin feature', risk: 'medium' },
  ],
}

/** A coding turn: two steps, one card of three items, then done. */
export const codeScript: Script = async (turn) => {
  turn.emit({ type: 'step.started', stepId: 's1', title: 'Refactor the module' })
  const approved = await turn.approve(THREE_ITEMS)
  turn.emit({ type: 'step.finished', stepId: 's1', status: 'done' })
  return `applied: ${approved.join(', ') || 'nothing'}`
}

/** A research turn: notes only. */
export const researchScript: Script = (turn) => {
  turn.note('searching the web')
  turn.note('reading 3 sources')
  return Promise.resolve('Found it.')
}

/** A turn that waits until cancelled or released. */
export const slowScript: Script = async (turn) => {
  turn.note('started')
  await turn.gate('go')
  return 'finished late'
}
