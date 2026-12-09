import { BookIcon } from '../../ui/icons.js'
import { SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

export function BrainSection({ draft, onOpenBrain }: SectionProps) {
  return (
    <SettingsCard title="Brain folder" blurb="Chosen in setup.">
      <div class="s-row">
        <span class="s-tile">
          <BookIcon size={16} />
        </span>
        <span class="s-path">{draft.brainPath ?? 'Not set yet'}</span>
        {onOpenBrain !== undefined && (
          <button type="button" class="pill pill-quiet" onClick={onOpenBrain}>
            Open brain
          </button>
        )}
      </div>
    </SettingsCard>
  )
}
