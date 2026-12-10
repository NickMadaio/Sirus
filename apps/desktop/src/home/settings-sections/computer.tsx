import { EyeIcon } from '../../ui/icons.js'
import { MonitorIcon } from '../../ui/icons-settings.js'
import { ScreenAccessRow } from '../screen-access-row.js'
import { ChoiceCard, ChoiceGrid, PrivacyNote, SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

export function ComputerSection({ draft, onChange, screenApi }: SectionProps) {
  return (
    <SettingsCard title="Apps on this Mac">
      <ChoiceGrid>
        <ChoiceCard
          kind="checkbox"
          checked={draft.screen?.enabled === true}
          onChange={(on) => {
            onChange({ ...draft, screen: { enabled: on } })
          }}
          icon={<EyeIcon size={16} />}
          title="Let SIRUS see your screen when you ask"
          sub="Reads the text in the front window. Never password managers or private windows. Needs Screen Recording permission."
        />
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
      {draft.screen?.enabled === true && screenApi !== undefined && (
        <ScreenAccessRow access={screenApi.access} />
      )}
      <PrivacyNote>SIRUS asks before it touches each app, and you can say no.</PrivacyNote>
    </SettingsCard>
  )
}
