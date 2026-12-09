import { DEFAULT_FLOORS } from './floors.js'

export interface McpServerArgs {
  readonly dataDir: string | undefined
  readonly floors: readonly string[]
  readonly help: boolean
}

export const USAGE = `sirus-mcp: SIRUS as a stdio MCP server.

  --data-dir <path>   SIRUS's data folder (default: SIRUS_HOME or the platform default)
  --floors <a,b,c>    categories that always come back as input_required
                      (default: ${DEFAULT_FLOORS.join(',')})
  --help
`

/** Parse the command line. Throws a plain Error naming the bad flag. */
export function parseArgs(argv: readonly string[]): McpServerArgs {
  let dataDir: string | undefined
  let floors: readonly string[] = DEFAULT_FLOORS
  let help = false
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    const value = argv[index + 1]
    if (flag === '--help' || flag === '-h') {
      help = true
    } else if (flag === '--data-dir' || flag === '--floors') {
      if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`)
      index += 1
      if (flag === '--data-dir') dataDir = value
      else
        floors = value
          .split(',')
          .map((part) => part.trim())
          .filter((part) => part !== '')
    } else {
      throw new Error(`unknown option "${flag ?? ''}"`)
    }
  }
  return { dataDir, floors, help }
}
