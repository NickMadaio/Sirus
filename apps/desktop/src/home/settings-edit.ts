import { type ModelRole, type Settings } from '@sirus/app-api'
import { DEFAULT_PERMISSION_MODE, type PermissionMode } from '@sirus/contracts'

export type QuitChoice = NonNullable<Settings['unloadOnQuit']>

export const ROLE_LABELS: Readonly<Record<ModelRole, string>> = {
  small: 'Small (quick answers)',
  standard: 'Standard',
  large: 'Large (hard problems)',
  coder: 'Coder',
  vision: 'Vision (images)',
}

/** Pure: the settings a form edit produces (roots are one per line). */
export function withRoots(settings: Settings, text: string): Settings {
  return {
    ...settings,
    workspaceRoots: text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== ''),
  }
}

/** Pure: pick the model for a router role, or clear it (blank) so SIRUS chooses. */
export function withRole(settings: Settings, role: ModelRole, model: string): Settings {
  const kept = Object.entries(settings.roles ?? {}).filter(([name]) => name !== role)
  const next: [string, string][] = model === '' ? kept : [...kept, [role, model]]
  const rest = Object.fromEntries(Object.entries(settings).filter(([name]) => name !== 'roles'))
  return (next.length === 0 ? rest : { ...rest, roles: Object.fromEntries(next) }) as Settings
}

/** Set an optional text field, or drop the key entirely when the text is blank. */
export function optionalText<T extends object>(base: T, key: string, value: string): T {
  const rest = Object.fromEntries(Object.entries(base).filter(([name]) => name !== key))
  const text = value.trim()
  return (text === '' ? rest : { ...rest, [key]: text }) as T
}

/** The mode a chat starts in, in these settings. */
export function defaultModeOf(settings: Settings): PermissionMode {
  return settings.permissions?.defaultMode ?? DEFAULT_PERMISSION_MODE
}

/** Pure: choose the default mode. The key goes when it is the built-in default, so nothing looks edited. */
export function withDefaultMode(settings: Settings, mode: PermissionMode): Settings {
  const rest = Object.fromEntries(
    Object.entries(settings).filter(([key]) => key !== 'permissions'),
  ) as Settings
  return mode === DEFAULT_PERMISSION_MODE ? rest : { ...rest, permissions: { defaultMode: mode } }
}

/** The skills switched off in these settings. */
export function disabledSkills(settings: Settings): readonly string[] {
  return settings.skills?.disabled ?? []
}

/** The ids of the projects whose own skills are trusted in these settings. */
export function trustedProjects(settings: Settings): readonly string[] {
  return settings.skills?.trustedProjects ?? []
}

/** The skills part of the settings, or nothing when both lists are empty. */
function withSkillLists(
  settings: Settings,
  disabled: readonly string[],
  trusted: readonly string[],
): Settings {
  const rest = Object.fromEntries(Object.entries(settings).filter(([key]) => key !== 'skills'))
  if (disabled.length === 0 && trusted.length === 0) return rest as Settings
  const skills = { disabled: [...disabled].sort(), trustedProjects: [...trusted].sort() }
  return { ...rest, skills } as Settings
}

/** Pure: turn one skill on or off. The list stays sorted and the key goes when it is empty. */
export function withSkillOn(settings: Settings, name: string, on: boolean): Settings {
  const others = disabledSkills(settings).filter((entry) => entry !== name)
  return withSkillLists(settings, on ? others : [...others, name], trustedProjects(settings))
}

/** Pure: trust (or stop trusting) the skills in one project's folder. */
export function withProjectTrusted(settings: Settings, projectId: string, on: boolean): Settings {
  const others = trustedProjects(settings).filter((entry) => entry !== projectId)
  return withSkillLists(settings, disabledSkills(settings), on ? [...others, projectId] : others)
}

/** JSON with object keys in a fixed order, so two equal settings compare equal. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  )
}

/**
 * True when the draft plus the folder text differ from what is saved. Key order does not count:
 * the core answers a save with the settings in its own order, and that must not look like an edit.
 */
export function isDirty(saved: Settings, draft: Settings, rootsText: string): boolean {
  return canonical(withRoots(draft, rootsText)) !== canonical(saved)
}

/** True when a runtime URL points at this machine. */
export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  } catch {
    return false
  }
}
