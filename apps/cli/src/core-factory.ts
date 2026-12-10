import { resolve } from 'node:path'
import { availableMemoryBytes } from '@sirus/platform'
import { createSirusCore, type SirusCore } from '@sirus/runtime'
import type { CommandContext } from './commands/context.js'

export interface CoreChoices {
  /** The folder SIRUS may change; default the current folder. */
  readonly workspace?: string | undefined
  /** Allow a cold load or a reload (`--yes`). */
  readonly allowLoad?: boolean | undefined
  /** Offer only the demo tools, whatever the skill. */
  readonly demoTools?: boolean | undefined
  /** Let SIRUS use apps on this Mac (`--computer`). */
  readonly computer?: boolean | undefined
  /** Let SIRUS read the front window as text when asked (`--screen`). */
  readonly screen?: boolean | undefined
}

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/** The core the commands share, wired to this machine's env (or the test's fake one). */
export function createCliCore(ctx: CommandContext, choices: CoreChoices = {}): SirusCore {
  const { env, runtime, dirs } = ctx
  const brave = present(env.vars.SIRUS_BRAVE_API_KEY)
  const tavily = present(env.vars.SIRUS_TAVILY_API_KEY)
  const exa = present(env.vars.SIRUS_EXA_API_KEY)
  const searxng = present(env.vars.SIRUS_SEARXNG_URL)
  const workspace = resolve(env.cwd, choices.workspace ?? '.')
  return createSirusCore(
    {
      runtime: {
        kind: runtime.kind === 'openai' ? 'openai-compatible' : 'ollama',
        baseUrl: runtime.baseUrl,
      },
      dataDir: dirs.home,
      workspaceRoots: [workspace],
      generalFolder: workspace,
      ...(searxng === undefined ? {} : { searxngUrl: searxng }),
      search: {
        ...(brave === undefined ? {} : { braveApiKey: brave }),
        ...(tavily === undefined ? {} : { tavilyApiKey: tavily }),
        ...(exa === undefined ? {} : { exaApiKey: exa }),
      },
      allowColdLoad: choices.allowLoad === true,
      ...(choices.computer === true ? { computer: { enabled: true } } : {}),
      ...(choices.screen === true ? { screen: { enabled: true } } : {}),
    },
    {
      clock: env.clock,
      idGen: env.idGen,
      fetch: env.fetch,
      provider: ctx.provider,
      runTurn: env.runTurn,
      env: env.vars,
      os: { platform: env.platform, homeDir: env.homeDir },
      totalMemBytes: env.totalMemBytes,
      availableMemBytes: () =>
        availableMemoryBytes({ platform: env.platform, exec: env.exec, freemem: env.freeMemBytes }),
      ...(choices.demoTools === true ? { tools: env.createTools(env.clock).list() } : {}),
    },
  )
}
