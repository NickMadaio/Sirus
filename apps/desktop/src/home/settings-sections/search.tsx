import { GlobeIcon, SearchIcon } from '../../ui/icons.js'
import { optionalText } from '../settings-edit.js'
import { ChoiceCard, ChoiceGrid, Field, SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

export function SearchSection({ draft, onChange }: SectionProps) {
  return (
    <>
      <SettingsCard title="Search engines">
        <ChoiceGrid>
          <ChoiceCard
            kind="checkbox"
            checked={draft.search.ddgs}
            onChange={(on) => {
              onChange({ ...draft, search: { ...draft.search, ddgs: on } })
            }}
            icon={<SearchIcon size={16} />}
            title="Use DuckDuckGo as a fallback"
          />
          <ChoiceCard
            kind="checkbox"
            checked={draft.socialX === true}
            onChange={(on) => {
              onChange({ ...draft, socialX: on })
            }}
            icon={<GlobeIcon size={16} />}
            title="Include X (Twitter) in social search"
          />
        </ChoiceGrid>
      </SettingsCard>
      <SettingsCard title="SearXNG">
        <Field
          label="SearXNG URL"
          hint="Optional. Without it SIRUS falls back to the built-in search."
        >
          <input
            type="url"
            value={draft.search.searxngUrl ?? ''}
            onInput={(event) => {
              onChange({
                ...draft,
                search: optionalText(draft.search, 'searxngUrl', event.currentTarget.value),
              })
            }}
          />
        </Field>
      </SettingsCard>
    </>
  )
}
