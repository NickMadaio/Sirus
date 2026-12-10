import type { AppClient, StarterSet } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { SuggestedModels } from '../../setup/SuggestedModels.js'
import { SettingsCard } from '../settings-parts.js'

/** What the Suggested models card needs from the core: the list, and the download calls. */
export type SuggestedApi = Pick<AppClient, 'pullModel' | 'pullInfo' | 'cancelPull'> & {
  readonly setup: Pick<AppClient['setup'], 'models'>
}

interface Props {
  readonly api: SuggestedApi
  /** Called after a download ends, so the rest of the page sees the new model. */
  readonly onChanged?: (() => void) | undefined
}

/** Settings › Models: the same suggested models as setup, with "Get it" and progress. */
export function SuggestedSection({ api, onChanged }: Props) {
  const [set, setSet] = useState<StarterSet | null>(null)
  const changed = useRef(onChanged)
  changed.current = onChanged
  const load = (): void => {
    api.setup.models().then(
      (data) => {
        setSet(data.starterSet ?? null)
      },
      () => undefined,
    )
  }
  useEffect(load, [api])
  if (set === null) return null
  return (
    <SettingsCard
      title="Suggested models"
      blurb="Examples that fit this computer. Nothing downloads until you click Get it."
    >
      <SuggestedModels
        client={api}
        set={set}
        reload={() => {
          load()
          changed.current?.()
        }}
      />
    </SettingsCard>
  )
}
