/** How a tool's arguments map onto the policy gate's checks. */
export interface ShellHint {
  readonly tool: string
  /** The argument holding the command line the gate must classify. */
  readonly argName: string
  /** The argument holding the folder the command runs in, if any. */
  readonly cwdArg: string
}

export interface FileHint {
  readonly tool: string
  /** Arguments that hold paths (a string, or a list of strings). */
  readonly pathArgs: readonly string[]
  /** True when the tool changes the file system. */
  readonly write: boolean
}

export interface PolicyHints {
  readonly shellTools: readonly ShellHint[]
  readonly fileTools: readonly FileHint[]
}

export const policyHints: PolicyHints = Object.freeze({
  shellTools: Object.freeze([{ tool: 'run_shell', argName: 'command', cwdArg: 'cwd' }]),
  fileTools: Object.freeze([
    { tool: 'read_file', pathArgs: ['path'], write: false },
    { tool: 'list_dir', pathArgs: ['path'], write: false },
    { tool: 'search_files', pathArgs: ['path'], write: false },
    { tool: 'read_document', pathArgs: ['path'], write: false },
    { tool: 'edit_file', pathArgs: ['path'], write: true },
    { tool: 'write_file', pathArgs: ['path'], write: true },
    { tool: 'delete_paths', pathArgs: ['paths'], write: true },
  ]),
})
