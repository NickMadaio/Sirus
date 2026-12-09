import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import { createCdpClient, type CdpClient } from './cdp-client.js'
import { AttachedSchema, TargetCreatedSchema, TargetInfoEventSchema } from './cdp-schemas.js'
import { hashFile, type InstallRecord } from './install-record.js'
import { chromeArgs, type LaunchedBrowser, type Launcher } from './launcher.js'
import { profileDir, versionDir } from './paths.js'
import { createPage, type BrowserPage, type PageTiming } from './page.js'
import { createRequestGuard } from './request-guard.js'

const VersionSchema = z.looseObject({ userAgent: z.string().optional() })

export interface RunningBrowser {
  readonly client: CdpClient
  newPage(): Promise<BrowserPage>
  /** Stop the browser and everything in it. */
  stop(): Promise<void>
}

export interface RunningOptions {
  readonly dataDir: string
  readonly record: InstallRecord
  readonly launcher: Launcher
  readonly vetHost: (hostname: string) => Promise<string | undefined>
  readonly sleep: (ms: number) => Promise<void>
  readonly now: () => number
  readonly timing?: PageTiming | undefined
  /** Called once when the browser goes away, however it happens. */
  readonly onExit: () => void
}

/** Headless Chrome announces itself as "HeadlessChrome"; sites that serve it a lesser page get the plain name. */
const plainAgent = (agent: string | undefined): string | undefined =>
  agent?.replace('HeadlessChrome', 'Chrome')

/**
 * Check the installed program is the one that was downloaded, start it on a pipe and say hello.
 * A program that changed since the install is refused: its hash is compared at every launch.
 */
export async function startBrowser(options: RunningOptions): Promise<RunningBrowser> {
  const { dataDir, record } = options
  const program = join(versionDir(dataDir, record.version), record.executable)
  const actual = await hashFile(program).catch(() => undefined)
  if (actual !== record.executableSha256) {
    throw new SirusError(
      'policy_denied',
      'The browser file is missing or has changed since it was installed. Remove it and install it again in Settings › Web.',
    )
  }
  await mkdir(profileDir(dataDir), { recursive: true, mode: 0o700 })
  const child: LaunchedBrowser = options.launcher(program, chromeArgs(profileDir(dataDir)))
  const client = createCdpClient(child.transport)
  let exited = false
  const exit = (): void => {
    if (exited) return
    exited = true
    options.onExit()
  }
  child.transport.onClose(exit)
  try {
    const version = await client.sendParsed(VersionSchema, 'Browser.getVersion')
    const userAgent = plainAgent(version.userAgent)
    const own = new Set<string>()
    client.on('Target.targetCreated', (params) => {
      const info = TargetInfoEventSchema.safeParse(params)
      // A page another page opened (a pop-up or a new tab) is closed: SIRUS works in its own pages.
      if (!info.success || info.data.targetInfo.type !== 'page') return
      if (info.data.targetInfo.openerId === undefined || own.has(info.data.targetInfo.targetId))
        return
      void client
        .send('Target.closeTarget', { targetId: info.data.targetInfo.targetId })
        .catch(() => undefined)
    })
    await client.send('Target.setDiscoverTargets', { discover: true })
    return {
      client,
      async newPage() {
        const created = await client.sendParsed(TargetCreatedSchema, 'Target.createTarget', {
          url: 'about:blank',
        })
        own.add(created.targetId)
        const attached = await client.sendParsed(AttachedSchema, 'Target.attachToTarget', {
          targetId: created.targetId,
          flatten: true,
        })
        return createPage({
          client,
          sessionId: attached.sessionId,
          targetId: created.targetId,
          guard: createRequestGuard({ vetHost: options.vetHost, now: options.now }),
          userAgent,
          sleep: options.sleep,
          now: options.now,
          timing: options.timing,
        })
      },
      async stop() {
        await client.send('Browser.close', {}, { timeoutMs: 2_000 }).catch(() => undefined)
        client.close()
        child.kill()
        exit()
      },
    }
  } catch (error) {
    client.close()
    child.kill()
    exit()
    throw error
  }
}
