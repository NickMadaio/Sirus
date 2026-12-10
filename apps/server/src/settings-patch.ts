import type { Settings, SettingsPatch } from '@sirus/app-api'

/** The saved settings with the patch's keys laid over them; a key the patch leaves out stays. */
export function mergeSettings(saved: Settings, patch: SettingsPatch): Settings {
  const given = Object.entries(patch).filter(([, value]) => value !== undefined)
  return { ...saved, ...Object.fromEntries(given) }
}
