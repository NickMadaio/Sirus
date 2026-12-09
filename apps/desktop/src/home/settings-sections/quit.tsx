import { PowerIcon } from '../../ui/icons-settings.js'
import type { QuitChoice } from '../settings-edit.js'
import { ChoiceCard, ChoiceGrid, PrivacyNote, SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

const CHOICES: readonly { value: QuitChoice; title: string; sub: string }[] = [
  { value: 'ask', title: 'Ask me whether to unload it', sub: 'A prompt each time you quit' },
  { value: 'unload', title: 'Always unload it', sub: 'Frees memory when SIRUS closes' },
  { value: 'keep', title: 'Always keep it loaded', sub: 'Starts faster next time' },
]

export function QuitSection({ draft, onChange }: SectionProps) {
  const chosen = draft.unloadOnQuit ?? 'ask'
  return (
    <SettingsCard title="When I quit SIRUS" blurb="What happens to the model SIRUS loaded.">
      <ChoiceGrid>
        {CHOICES.map((choice) => (
          <ChoiceCard
            key={choice.value}
            kind="radio"
            name="unload-on-quit"
            checked={chosen === choice.value}
            onChange={() => {
              onChange({ ...draft, unloadOnQuit: choice.value })
            }}
            icon={<PowerIcon size={16} />}
            title={choice.title}
            sub={choice.sub}
          />
        ))}
      </ChoiceGrid>
      <PrivacyNote>
        Only a model SIRUS loaded itself is ever unloaded, never another app's.
      </PrivacyNote>
    </SettingsCard>
  )
}
