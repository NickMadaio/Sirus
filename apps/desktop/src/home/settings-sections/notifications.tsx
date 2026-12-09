import { ensureNotifyPermission } from '../../notify/notifier.js'
import { bridge } from '../../ui/bridge.js'
import { BellIcon } from '../../ui/icons.js'
import { LockIcon } from '../../ui/icons-settings.js'
import { ChoiceCard, ChoiceGrid, PrivacyNote, SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

export function NotificationsSection({ draft, onChange }: SectionProps) {
  const notify = bridge().notify
  if (notify === undefined) {
    return (
      <SettingsCard title="Not available here">
        <p class="s-dim">Notifications work in the SIRUS desktop app.</p>
      </SettingsCard>
    )
  }
  const on = draft.notifications !== false
  return (
    <SettingsCard title="When SIRUS is in the back">
      <ChoiceGrid>
        <ChoiceCard
          kind="checkbox"
          checked={on}
          onChange={(next) => {
            onChange({ ...draft, notifications: next })
            // The one place the system may be asked, and only when the user turns this on.
            if (next) void ensureNotifyPermission(notify).catch(() => false)
          }}
          icon={<BellIcon size={16} />}
          title="Notify me when a chat needs me or finishes"
          sub="Only while SIRUS is in the back"
        />
        {on && (
          <ChoiceCard
            kind="checkbox"
            checked={draft.notificationTitles === true}
            onChange={(next) => {
              onChange({ ...draft, notificationTitles: next })
            }}
            icon={<LockIcon size={16} />}
            title="Include chat titles in notifications"
            sub="They can show on a locked screen"
          />
        )}
      </ChoiceGrid>
      <PrivacyNote>macOS asks once, when you first turn notifications on.</PrivacyNote>
    </SettingsCard>
  )
}
