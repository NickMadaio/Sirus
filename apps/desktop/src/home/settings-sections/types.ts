import type { ModelSummary, Settings } from '@sirus/app-api'

/** What every settings page gets: the draft, how to change it, and what the app can do. */
export interface SectionProps {
  readonly draft: Settings
  readonly onChange: (next: Settings) => void
  readonly models: readonly ModelSummary[]
  /** Workspace folders as text, one per line. */
  readonly roots: string
  readonly onRoots: (text: string) => void
  /** Runs inside the desktop shell, so it can quit, notify and so on. */
  readonly inShell: boolean
  /** A companion app that owns the chat bar, or null. */
  readonly claimOwner: string | null
  readonly onRunSetup?: (() => void) | undefined
  readonly onOpenBrain?: (() => void) | undefined
}
