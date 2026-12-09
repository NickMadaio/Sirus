import { useEffect } from 'preact/hooks'
import { GlobeIcon } from '../../ui/icons.js'
import { optionalText } from '../settings-edit.js'
import { ChoiceCard, ChoiceGrid, Field, SettingsCard } from '../settings-parts.js'
import { BrowserCard } from './browser-card.js'
import { SearchChainCard } from './search-chain-card.js'
import type { SectionProps } from './types.js'

export function SearchSection({ draft, onChange, web }: SectionProps) {
  // Ask where the downloads stand each time the page opens.
  useEffect(() => {
    void web?.refresh()
  }, [])
  return (
    <>
      <BrowserCard draft={draft} onChange={onChange} web={web} />
      <SearchChainCard draft={draft} onChange={onChange} web={web} />
      <SettingsCard title="Social search">
        <ChoiceGrid>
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
