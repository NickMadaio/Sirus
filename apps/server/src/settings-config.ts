import { join } from 'node:path'
import type { Settings } from '@sirus/app-api'
import { SirusCoreConfigSchema, type SirusCoreConfigInput } from '@sirus/runtime'
import { defaultSettings } from '@sirus/setup'

export type Env = Readonly<Record<string, string | undefined>>

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/** What the app starts with before the user changes anything (shared with `sirus setup`). */
export { defaultSettings }

/**
 * The folder a turn works in when the user named none: a visible folder in the home folder, not
 * inside the data folder (which holds SIRUS's own protected files). Created on first use.
 */
export const defaultWorkspace = (home: string): string => join(home, 'SIRUS Workspace')

/** The role assignments, with the built-in model as the small role when nobody chose one. */
function withBuiltinRole(
  roles: Settings['roles'],
  builtin: string | undefined,
): { roles?: NonNullable<Settings['roles']> } {
  if (roles?.small !== undefined || builtin === undefined) {
    return roles === undefined ? {} : { roles }
  }
  return { roles: { ...roles, small: builtin } }
}

/**
 * Settings plus the environment (API keys never go in the settings file) as core config. `home`
 * is the user's home folder, passed in so tests never touch the real one.
 */
export function toCoreConfig(
  settings: Settings,
  dataDir: string,
  env: Env,
  home: string,
  /** SIRUS's built-in model: the small role's pick unless the user assigned one. */
  builtinModel?: string,
  /** The decision model that routes in orchestrator mode (Ollama only). */
  decisionModel?: string,
): SirusCoreConfigInput {
  const brave = present(env.SIRUS_BRAVE_API_KEY)
  const tavily = present(env.SIRUS_TAVILY_API_KEY)
  const exa = present(env.SIRUS_EXA_API_KEY)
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
      ...(exa === undefined ? {} : { exaApiKey: exa }),
      cloudKeyless: settings.search.cloudKeyless !== false,
      browserFallback: settings.search.browserFallback !== false,
    },
    ...(settings.defaultModel === undefined || settings.defaultModel === ''
      ? {}
      : { defaultModel: settings.defaultModel }),
    social: { x: settings.socialX === true },
    computer: { enabled: settings.computerUse === true },
    screen: { enabled: settings.screen?.enabled === true },
    browser: { enabled: settings.browser?.enabled === true },
    ...(settings.permissions === undefined ? {} : { permissions: settings.permissions }),
    skills: {
      disabled: settings.skills?.disabled ?? [],
      trustedProjects: settings.skills?.trustedProjects ?? [],
    },
    ...(decisionModel === undefined || settings.runtime.kind !== 'ollama'
      ? {}
      : { decision: { model: decisionModel, warm: settings.orchestrator !== false } }),
    ...withBuiltinRole(settings.roles, builtinModel),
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
