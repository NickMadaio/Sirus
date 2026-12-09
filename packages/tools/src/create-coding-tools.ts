import type { ToolDefinition } from '@sirus/contracts'
import { createClipboardTools } from './clipboard-tools.js'
import { createDeletePathsTool } from './delete-paths.js'
import type { CodingToolDeps } from './deps.js'
import { createEditFileTool } from './edit-file.js'
import { createListDirTool } from './list-dir.js'
import { createReadDocumentTool } from './read-document.js'
import { createReadFileTool } from './read-file.js'
import { createRunShellTool } from './run-shell.js'
import { createSearchFilesTool } from './search-files.js'
import { createWriteFileTool } from './write-file.js'

export interface CodingToolOptions {
  /** Extra environment variable names `run_shell` may pass through. */
  readonly extraEnvNames?: readonly string[]
  /** Make `run_shell` refuse without a policy decision in the context. */
  readonly requirePolicyDecision?: boolean
}

/** Every coding-layer tool, ready to register. */
export function createCodingTools(
  deps: CodingToolDeps,
  options: CodingToolOptions = {},
): readonly ToolDefinition[] {
  const { platform } = deps
  const shell = createRunShellTool({
    os: platform.os,
    env: platform.env,
    ...(options.extraEnvNames === undefined ? {} : { extraEnvNames: options.extraEnvNames }),
    ...(options.requirePolicyDecision === undefined
      ? {}
      : { requirePolicyDecision: options.requirePolicyDecision }),
  })
  const tools = [
    createReadFileTool(),
    createListDirTool(),
    createSearchFilesTool(platform),
    createEditFileTool(deps),
    createWriteFileTool(deps),
    createDeletePathsTool(deps),
    shell,
    ...createClipboardTools(platform),
    createReadDocumentTool(),
  ]
  return tools
}
