import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio, type StdioServerHandle } from '@modelcontextprotocol/server/stdio'
import type { Transport } from '@modelcontextprotocol/server'
import type { SirusCore } from '@sirus/runtime'
import { DEFAULT_FLOORS } from './floors.js'
import { stderrLogger, type Logger } from './logger.js'
import type { TaskEngine } from './task-engine.js'
import { clientDeclaresTasks, tasksExtension } from './tasks-extension.js'
import { registerBrowseTools } from './tools-browse.js'
import { registerTaskTools } from './tools-task.js'

export const SERVER_NAME = 'sirus'

export interface SirusMcpOptions {
  readonly core: SirusCore
  readonly engine: TaskEngine
  /**
   * Item categories that always come back to the caller as `input_required`. Every
   * confirm-tier approval does anyway (this server's core has no "always allow" rules); the
   * floors are named on the card so the caller's own floors can be applied. Default: spend,
   * outgoing, self_code, permission.
   */
  readonly floors?: readonly string[]
  readonly version?: string
  readonly logger?: Logger
  /** Called once the connection ends, after live tasks have been cancelled. */
  readonly onClosed?: () => void
  /** Serve over this transport instead of the process's stdio (tests). */
  readonly transport?: Transport
}

/** One MCP server for one connection: the tools, the tasks extension, and the close hook. */
export function createSirusMcpServer(options: SirusMcpOptions): McpServer {
  const floors = options.floors ?? DEFAULT_FLOORS
  const logger = options.logger ?? stderrLogger
  const server = new McpServer(
    { name: SERVER_NAME, version: options.version ?? '0.0.0' },
    { extensions: [tasksExtension(options.engine, floors)] },
  )
  registerTaskTools(server, {
    engine: options.engine,
    floors,
    clientHasTasks: clientDeclaresTasks,
  })
  registerBrowseTools(server, options.core)
  server.server.onclose = () => {
    options.engine
      .cancelAll()
      .then((count) => {
        logger.info(`connection closed; cancelled ${String(count)} live task(s)`)
      })
      .catch((error: unknown) => {
        logger.error(`could not cancel tasks on close: ${String(error)}`)
      })
      .finally(() => options.onClosed?.())
  }
  return server
}

/** Serve SIRUS over stdio (or the given transport) until the client goes away. */
export function serveSirus(options: SirusMcpOptions): StdioServerHandle {
  return serveStdio(
    () => createSirusMcpServer(options),
    options.transport === undefined ? {} : { transport: options.transport },
  )
}
