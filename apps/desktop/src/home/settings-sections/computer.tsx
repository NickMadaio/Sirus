import { MonitorIcon } from '../../ui/icons-settings.js'
import { ChoiceCard, ChoiceGrid, PrivacyNote, SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

export function ComputerSection({ draft, onChange }: SectionProps) {
  return (
    <SettingsCard title="Apps on this Mac">
      <ChoiceGrid>
        <ChoiceCard
          kind="checkbox"
          checked={draft.computerUse === true}
          onChange={(on) => {
            onChange({ ...draft, computerUse: on })
          }}
          icon={<MonitorIcon size={16} />}
          title="Let SIRUS use apps on this Mac"
          sub="Asks per app"
        />
      </ChoiceGrid>
      <PrivacyNote>SIRUS asks before it touches each app, and you can say no.</PrivacyNote>
    </SettingsCard>
  )
}
