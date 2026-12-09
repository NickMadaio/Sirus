import type { Settings, SetupAccounts } from '@sirus/app-api'

export const X_NOTE =
  'Off by default. When on, social search also looks at X through a web search of the site. ' +
  'Using your own X API key or a logged-in browser comes later.'
export const REDDIT_NOTE =
  'Reddit works without an account today. Signing in with your own Reddit app (OAuth) comes later.'
export const CLOUD_NOTE =
  'Cloud models (an Anthropic or OpenAI key) are optional and come later. Keys will go in your keychain, never in a file.'

/** Every account is off until the user turns it on. */
export function accountsFor(settings: Settings): SetupAccounts {
  return {
    x: { enabled: settings.socialX === true, note: X_NOTE },
    reddit: { available: false, note: REDDIT_NOTE },
    cloud: { available: false, note: CLOUD_NOTE },
  }
}

export function withSocialX(settings: Settings, enabled: boolean): Settings {
  return { ...settings, socialX: enabled }
}
