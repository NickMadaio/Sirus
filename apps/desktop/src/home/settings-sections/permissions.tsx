import { LockIcon } from '../../ui/icons-settings.js'
import { ModeIcon } from '../../ui/icons-modes.js'
import { ChoiceCard, SettingsCard } from '../settings-parts.js'
import { ALWAYS_PROTECTED, MODES } from '../permission-modes.js'
import { defaultModeOf, withDefaultMode } from '../settings-edit.js'
import type { SectionProps } from './types.js'

/** The default permission mode as five choosable cards, and what no mode ever lifts. */
export function PermissionsSection({ draft, onChange }: SectionProps) {
  const current = defaultModeOf(draft)
  return (
    <>
      <SettingsCard
        title="When SIRUS asks"
        blurb="The mode new chats start in. You can change it for one chat from the box where you type."
      >
        <div class="pill-grid mode-grid" role="radiogroup" aria-label="Default permission mode">
          {MODES.map((mode) => (
            <div key={mode.id} class="mode-card" data-mode={mode.id}>
              <ChoiceCard
                kind="radio"
                name="default-permission-mode"
                checked={mode.id === current}
                onChange={(checked) => {
                  if (checked) onChange(withDefaultMode(draft, mode.id))
                }}
                icon={<ModeIcon mode={mode.id} size={16} />}
                title={mode.label}
                sub={mode.blurb}
              />
            </div>
          ))}
        </div>
      </SettingsCard>
      <SettingsCard title="Always protected" blurb="These hold in every mode, including Don't ask.">
        <ul class="s-protected">
          {ALWAYS_PROTECTED.map((line) => (
            <li key={line}>
              <LockIcon size={12} />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </SettingsCard>
    </>
  )
}
