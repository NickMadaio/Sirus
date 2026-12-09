import { join } from 'node:path'
import { DEFAULT_SHORTCUT, type Settings } from '@sirus/app-api'
import { SirusCoreConfigSchema, ollamaUrlFromEnv, type SirusCoreConfigInput } from '@sirus/runtime'

export type Env = Readonly<Record<string, string | undefined>>

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/** What the app starts with before the user changes anything. */
export function defaultSettings(env: Env): Settings {
  const searxngUrl = present(env.SIRUS_SEARXNG_URL)
  return {
    runtime: { kind: 'ollama', baseUrl: ollamaUrlFromEnv(env) },
    orchestrator: false,
    search: { ...(searxngUrl === undefined ? {} : { searxngUrl }), ddgs: true },
    shortcut: DEFAULT_SHORTCUT,
    workspaceRoots: [],
  }
}

/**
 * The folder a turn works in when the user named none: a visible folder in the home folder, not
 * inside the data folder (which holds SIRUS's own protected files). Created on first use.
 */
export const defaultWorkspace = (home: string): string => join(home, 'SIRUS Workspace')

/**
 * Settings plus the environment (API keys never go in the settings file) as core config. `home`
 * is the user's home folder, passed in so tests never touch the real one.
 */
export function toCoreConfig(
  settings: Settings,
  dataDir: string,
  env: Env,
  home: string,
): SirusCoreConfigInput {
  const brave = present(env.SIRUS_BRAVE_API_KEY)
  const tavily = present(env.SIRUS_TAVILY_API_KEY)
  const apiKey = present(env.SIRUS_OPENAI_API_KEY)
  const searxng = present(settings.search.searxngUrl)
  const roots = settings.workspaceRoots.filter((root) => root !== '')
  return {
    runtime: {
      kind: settings.runtime.kind,
      baseUrl: settings.runtime.baseUrl,
      ...(apiKey === undefined ? {} : { apiKey }),
    },
    dataDir,
    workspaceRoots: roots.length > 0 ? roots : [defaultWorkspace(home)],
    ...(searxng === undefined ? {} : { searxngUrl: searxng }),
    ddgs: settings.search.ddgs,
    search: {
      ...(brave === undefined ? {} : { braveApiKey: brave }),
      ...(tavily === undefined ? {} : { tavilyApiKey: tavily }),
    },
    ...(settings.defaultModel === undefined || settings.defaultModel === ''
      ? {}
      : { defaultModel: settings.defaultModel }),
    social: { x: settings.socialX === true },
    computer: { enabled: settings.computerUse === true },
    ...(settings.roles === undefined ? {} : { roles: settings.roles }),
    ...(settings.routerPolicy === undefined ? {} : { routerPolicy: settings.routerPolicy }),
  }
}

/** Throws a Zod error (so a PUT answers 400) when the settings cannot make a core. */
export function assertValidSettings(
  settings: Settings,
  dataDir: string,
  env: Env,
  home: string,
): void {
  SirusCoreConfigSchema.parse(toCoreConfig(settings, dataDir, env, home))
}
