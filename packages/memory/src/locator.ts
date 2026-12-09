import path from 'node:path'
import { z } from 'zod'
import { atomicWriteFile, readTextIfExists } from './fs-util.js'

/** The tiny file every brain-speaking app reads and writes. */
export const LocatorSchema = z.looseObject({
  path: z.string().min(1),
  brainId: z.uuidv4(),
  updatedBy: z.string().min(1),
  updatedAt: z.iso.datetime(),
})

export type Locator = z.infer<typeof LocatorSchema>

export interface LocatorLocation {
  readonly platform: NodeJS.Platform
  readonly home: string
  readonly env: Readonly<Record<string, string | undefined>>
}

/** Where the locator lives. Home and environment are injected so tests never touch the real ones. */
export function locatorFilePath({ platform, home, env }: LocatorLocation): string {
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'SharedBrain', 'locator.json')
  }
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA ?? path.win32.join(home, 'AppData', 'Local')
    return path.win32.join(base, 'SharedBrain', 'locator.json')
  }
  const data = env.XDG_DATA_HOME
  const base = data !== undefined && data !== '' ? data : path.join(home, '.local', 'share')
  return path.join(base, 'SharedBrain', 'locator.json')
}

/** The locator, or `null` when it is missing or does not validate. */
export async function readLocator(file: string): Promise<Locator | null> {
  const text = await readTextIfExists(file)
  if (text === null) return null
  try {
    const parsed = LocatorSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export async function writeLocator(file: string, locator: Locator): Promise<void> {
  const checked = LocatorSchema.parse(locator)
  await atomicWriteFile(file, `${JSON.stringify(checked, null, 2)}\n`)
}
