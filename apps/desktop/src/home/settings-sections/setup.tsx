import { SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

export function SetupSection({ onRunSetup }: SectionProps) {
  return (
    <SettingsCard
      title="First-run setup"
      blurb="Models, brain, search, accounts and permissions, one step at a time."
    >
      {onRunSetup === undefined ? (
        <p class="s-dim">Setup is not available here.</p>
      ) : (
        <button type="button" class="pill pill-quiet s-act" onClick={onRunSetup}>
          Run setup again
        </button>
      )}
    </SettingsCard>
  )
}
