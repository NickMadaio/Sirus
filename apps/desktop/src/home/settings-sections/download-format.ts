import type { BrowserInfo } from '@sirus/app-api'

/** The parts of a download's state the card draws; the browser and the search tools share them. */
export type DownloadInfo = Pick<BrowserInfo, 'status' | 'enabled' | 'version' | 'error'> & {
  readonly progress?: DownloadProgress | undefined
}

export interface DownloadProgress {
  readonly phase: string
  readonly receivedBytes: number
  readonly totalBytes?: number | undefined
}

export const PHASE_LABELS: Readonly<Record<string, string>> = {
  manifest: 'Getting the list',
  download: 'Downloading',
  verify: 'Checking',
  extract: 'Unpacking',
}

const MB = 1_000_000

/** Whole megabytes, as people read download sizes. */
export function megabytes(bytes: number): number {
  return Math.round(bytes / MB)
}

/** "Downloading · 34 of 112 MB", or "Checking" when there is no size to show. */
export function progressText(progress: DownloadProgress): string {
  const phase = PHASE_LABELS[progress.phase] ?? 'Working'
  if (progress.phase !== 'download' || progress.receivedBytes <= 0) return phase
  const done = megabytes(progress.receivedBytes)
  const total = progress.totalBytes
  return total === undefined || total <= 0
    ? `${phase} · ${done} MB`
    : `${phase} · ${done} of ${megabytes(total)} MB`
}

/** How far along, 0 to 1, or null when the size is not known yet. */
export function progressFraction(progress: DownloadProgress): number | null {
  const total = progress.totalBytes
  if (total === undefined || total <= 0) return null
  return Math.min(1, Math.max(0, progress.receivedBytes / total))
}

export type DownloadView = 'hidden' | 'save-first' | 'install' | 'downloading' | 'ready' | 'error'

/**
 * What to show under a download's switch. `on` is the draft switch; `info.enabled` is what is
 * saved, and the core only downloads once the switch is saved on.
 */
export function downloadView(info: DownloadInfo | null, on: boolean): DownloadView {
  if (info === null) return 'hidden'
  if (info.status === 'downloading') return 'downloading'
  if (info.status === 'ready') return 'ready'
  if (info.status === 'error') return 'error'
  if (!on) return 'hidden'
  return info.enabled ? 'install' : 'save-first'
}
