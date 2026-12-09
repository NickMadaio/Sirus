import { PrivacyNote, SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

export function FoldersSection({ roots, onRoots }: SectionProps) {
  return (
    <SettingsCard title="Folders" blurb="One folder per line. SIRUS only works inside these.">
      <textarea
        class="s-area"
        aria-label="Workspace folders"
        rows={7}
        value={roots}
        onInput={(event) => {
          onRoots(event.currentTarget.value)
        }}
      />
      <PrivacyNote>Anything outside these folders stays out of reach.</PrivacyNote>
    </SettingsCard>
  )
}
