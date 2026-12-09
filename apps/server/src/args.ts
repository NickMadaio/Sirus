import { z } from 'zod'

export interface ServerArgs {
  readonly port: number | undefined
  readonly dataDir: string | undefined
  readonly devOrigins: readonly string[]
}

const PortSchema = z.coerce.number().int().min(0).max(65535)

/** The origins the packaged app loads from. */
export const APP_ORIGINS: readonly string[] = ['tauri://localhost', 'http://tauri.localhost']

/** `--port N`, `--data-dir PATH`, `--dev-origin URL` (repeatable). Anything else is an error. */
export function parseArgs(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): ServerArgs {
  let port: number | undefined
  let dataDir: string | undefined
  let devOrigins: readonly string[] = []
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index]
    const value = argv[index + 1]
    if (value === undefined) throw new Error(`${String(flag)} needs a value`)
    if (flag === '--port') port = PortSchema.parse(value)
    else if (flag === '--data-dir') dataDir = value
    else if (flag === '--dev-origin') devOrigins = [...devOrigins, new URL(value).origin]
    else throw new Error(`Unknown option ${String(flag)}`)
  }
  const fromEnv = env.SIRUS_PORT
  if (port === undefined && fromEnv !== undefined && fromEnv !== '')
    port = PortSchema.parse(fromEnv)
  return { port, dataDir, devOrigins }
}
