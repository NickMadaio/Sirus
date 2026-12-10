import { SettingsCard } from '../settings-parts.js'

declare const __APP_VERSION__: string | undefined

/** The app version, or `dev` where the build did not stamp one. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'

export function AboutSection() {
  return (
    <SettingsCard
      title="SIRUS"
      blurb="An open-source agent for local models. Your chats and files stay on this Mac."
    >
      <p class="s-dim">Version {APP_VERSION}</p>
      <p class="s-dim">
        New look: a deep-blue sky, Sirius for the interface and gold for what needs you.
      </p>
    </SettingsCard>
  )
}
