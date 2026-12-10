import type { AppClient, PullInfo, StarterSet } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { PullProgress } from './PullProgress.js'
import { watchPull } from './pull-flow.js'
import { fitText, installedText, kindLabel, sizeText } from './suggested-view.js'

const POLL_MS = 700

export type SuggestedClient = Pick<AppClient, 'pullModel' | 'pullInfo' | 'cancelPull'>

interface Props {
  readonly client: SuggestedClient
  readonly set: StarterSet
  /** Read the model lists again (after a download, or a cancel). */
  readonly reload: () => void
}

interface Active {
  readonly name: string
  readonly info: PullInfo | null
}

/**
 * Suggested models for this machine's memory, the SIRUS picks first: what each is good for, how big, how well it fits,
 * and a "Get it" button, the one click that downloads it. One download runs at a time, with
 * progress and Cancel. Ones already installed say so. Any model from the library works too.
 */
export function SuggestedModels({ client, set, reload }: Props) {
  const [active, setActive] = useState<Active | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const get = async (name: string): Promise<void> => {
    setProblem(null)
    setActive({ name, info: null })
    const failure = await watchPull(client, name, {
      intervalMs: POLL_MS,
      onProgress: (info) => {
        setActive({ name, info })
      },
    })
    setActive(null)
    setProblem(failure)
    reload()
  }

  return (
    <section class="setup-ask suggested-models" aria-label="Suggested models">
      <h3 class="setup-h">Suggested models</h3>
      <p class="setup-note">
        For {String(set.memoryGb)} GB of memory. {set.label}
      </p>
      <ul class="setup-list">
        {set.models.map((model) => {
          const mine = active?.name === model.name
          return (
            <li key={model.name} class="setup-row">
              <span class="setup-row-main">
                <strong>
                  {model.name} <small>{sizeText(model)}</small>
                  {model.pick === true && <span class="setup-tag">SIRUS pick</span>}
                </strong>
                <small>
                  {kindLabel(model)} · {model.note} · {fitText(model)}
                </small>
                {model.hint !== undefined && <small>{model.hint}</small>}
                {mine && <PullProgress info={active.info} />}
              </span>
              {model.installed && <span class="setup-tag">{installedText(model)}</span>}
              {!model.installed && mine && (
                <button
                  type="button"
                  class="pill pill-quiet"
                  onClick={() => void client.cancelPull().catch(() => undefined)}
                >
                  Cancel
                </button>
              )}
              {!model.installed && !mine && (
                <button
                  type="button"
                  class="pill pill-accent"
                  disabled={active !== null}
                  aria-label={`Get ${model.name}`}
                  onClick={() => void get(model.name)}
                >
                  Get it ({sizeText(model)})
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {problem !== null && (
        <p class="setup-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  )
}
