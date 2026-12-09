import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import {
  RUNTIME_KINDS,
  ollamaUrlFromEnv,
  resolveSirusHome,
  type SirusCoreConfigInput,
} from '@sirus/runtime'

export type Env = Readonly<Record<string, string | undefined>>

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/** The part of the app's `settings.json` this server reads. Unknown keys are ignored. */
const SavedSettingsSchema = z.looseObject({
  runtime: z.looseObject({ kind: z.enum(RUNTIME_KINDS), baseUrl: z.string().min(1) }).optional(),
  defaultModel: z.string().optional(),
  workspaceRoots: z.array(z.string()).optional(),
  search: z
    .looseObject({ searxngUrl: z.string().optional(), ddgs: z.boolean().optional() })
    .optional(),
})

type SavedSettings = z.infer<typeof SavedSettingsSchema>

export function resolveDataDir(explicit: string | undefined, env: Env): string {
  return (
    present(explicit) ??
    resolveSirusHome({ vars: env, platform: process.platform, homeDir: homedir() })
  )
}

async function readSettings(dataDir: string): Promise<SavedSettings> {
  try {
    const raw = await readFile(join(dataDir, 'settings.json'), 'utf8')
    const parsed = SavedSettingsSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : {}
  } catch {
    return {}
  }
}

/**
 * The core's config from the app's saved settings and the environment, the same way the HTTP
 * server builds it (`apps/server/src/settings-config.ts`).
 *
 * It never sets `rules`: this core has no "always allow" rule that could approve something on
 * ORION's behalf, so every confirm-tier approval reaches the client.
 */
export async function loadCoreConfig(dataDir: string, env: Env): Promise<SirusCoreConfigInput> {
  const saved = await readSettings(dataDir)
  const apiKey = present(env.SIRUS_OPENAI_API_KEY)
  const brave = present(env.SIRUS_BRAVE_API_KEY)
  const tavily = present(env.SIRUS_TAVILY_API_KEY)
  const searxng = present(saved.search?.searxngUrl) ?? present(env.SIRUS_SEARXNG_URL)
  const roots = (saved.workspaceRoots ?? []).filter((root) => root !== '')
  const runtime = saved.runtime ?? { kind: 'ollama' as const, baseUrl: ollamaUrlFromEnv(env) }
  const defaultModel = present(saved.defaultModel)
  return {
    runtime: {
      kind: runtime.kind,
      baseUrl: runtime.baseUrl,
      ...(apiKey === undefined ? {} : { apiKey }),
    },
    dataDir,
    workspaceRoots: roots.length > 0 ? roots : [join(dataDir, 'workspace')],
    ...(searxng === undefined ? {} : { searxngUrl: searxng }),
    ddgs: saved.search?.ddgs ?? true,
    search: {
      ...(brave === undefined ? {} : { braveApiKey: brave }),
      ...(tavily === undefined ? {} : { tavilyApiKey: tavily }),
    },
    ...(defaultModel === undefined ? {} : { defaultModel }),
  }
}
