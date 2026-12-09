/** Where the server says what it is doing. stdout is the MCP wire, so logs go to stderr only. */
export interface Logger {
  info(message: string): void
  error(message: string): void
}

export const stderrLogger: Logger = {
  info: (message) => {
    process.stderr.write(`sirus-mcp: ${message}\n`)
  },
  error: (message) => {
    process.stderr.write(`sirus-mcp: error: ${message}\n`)
  },
}

export const silentLogger: Logger = {
  info: () => undefined,
  error: () => undefined,
}
