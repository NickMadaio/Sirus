/** Where a command writes. Commands never touch `process` or `console` themselves. */
export interface CliIo {
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
}
