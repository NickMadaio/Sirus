import { useState } from 'preact/hooks'
import { ConfirmPopover } from '../confirm-popover.js'
import {
  downloadView,
  progressFraction,
  progressText,
  type DownloadInfo,
} from './download-format.js'

interface Props {
  /** What the core last said; null until it has. */
  readonly info: DownloadInfo | null
  /** The draft switch for this download. */
  readonly on: boolean
  readonly installLabel: string
  readonly readyLabel: string
  /** What removing deletes, said plainly in the confirmation. */
  readonly removeBody: string
  readonly onInstall: () => Promise<unknown>
  readonly onRemove: () => Promise<unknown>
}

function messageOf(caught: unknown): string {
  return caught instanceof Error ? caught.message : 'That did not work. Try again.'
}

function Progress({ info }: { readonly info: DownloadInfo }) {
  const progress = info.progress ?? { phase: 'manifest', receivedBytes: 0 }
  const fraction = progressFraction(progress)
  return (
    <div class="dl-progress">
      <div
        class="dl-bar"
        role="progressbar"
        aria-label="Download progress"
        aria-valuemin={0}
        aria-valuemax={100}
        {...(fraction === null ? {} : { 'aria-valuenow': Math.round(fraction * 100) })}
      >
        <span
          class={fraction === null ? 'dl-fill dl-fill-wait' : 'dl-fill'}
          style={{ width: fraction === null ? '35%' : `${Math.round(fraction * 100)}%` }}
        />
      </div>
      <small class="dl-text" role="status">
        {progressText(progress)}
      </small>
    </div>
  )
}

/**
 * The part under a download's switch, shared by the browser and the local search tools: an
 * install button once the switch is saved on, then progress, then "Ready" with a quiet Remove.
 * A failure shows in place with a Retry.
 */
export function DownloadStatus(props: Props) {
  const { info, on } = props
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const view = downloadView(info, on)

  const run = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      await work()
    } catch (caught) {
      setFailure(messageOf(caught))
    } finally {
      setBusy(false)
    }
  }

  if (view === 'hidden' || info === null) return null
  if (view === 'save-first') {
    return <p class="dl-note">Press Save to turn this on, then you can install it.</p>
  }
  if (view === 'downloading') return <Progress info={info} />
  const install = (label: string) => (
    <button
      type="button"
      class="pill pill-accent"
      disabled={busy}
      onClick={() => {
        void run(props.onInstall)
      }}
    >
      {label}
    </button>
  )
  return (
    <div class="dl-state">
      {view === 'install' && install(props.installLabel)}
      {view === 'error' && (
        <>
          <p class="dl-error" role="alert">
            {info.error ?? 'The download did not finish.'}
          </p>
          {info.enabled && install('Retry')}
        </>
      )}
      {view === 'ready' && (
        <div class="dl-ready">
          <span class="dl-ready-text">{props.readyLabel}</span>
          <div class="dl-remove">
            <button
              type="button"
              class="pill pill-quiet"
              disabled={busy}
              onClick={() => {
                setConfirming(true)
              }}
            >
              Remove
            </button>
            {confirming && (
              <ConfirmPopover
                title="Remove it?"
                body={props.removeBody}
                confirmLabel="Remove"
                danger
                style="position:absolute;right:0;top:calc(100% + 6px)"
                onConfirm={() => {
                  setConfirming(false)
                  void run(props.onRemove)
                }}
                onCancel={() => {
                  setConfirming(false)
                }}
              />
            )}
          </div>
        </div>
      )}
      {failure !== null && (
        <p class="dl-error" role="alert">
          {failure}
        </p>
      )}
    </div>
  )
}
