import type { PullInfo } from '@sirus/app-api'
import { formatBytes } from '../state/selectors.js'

/** The bar and the bytes line of a model download; a wait bar until the size is known. */
export function PullProgress({ info }: { readonly info: PullInfo | null }) {
  const total = info?.totalBytes ?? 0
  const done = info?.completedBytes ?? 0
  const fraction = total > 0 ? Math.min(1, done / total) : null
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
          style={{ width: fraction === null ? '35%' : `${String(Math.round(fraction * 100))}%` }}
        />
      </div>
      <div class="dl-line">
        <small class="dl-text" role="status">
          {fraction === null
            ? (info?.step ?? 'Starting…')
            : `${formatBytes(done)} of ${formatBytes(total)}`}
        </small>
        {fraction !== null && (
          <small class="dl-pct">{`${String(Math.round(fraction * 100))}%`}</small>
        )}
      </div>
    </div>
  )
}
