import type { CreateSkillBody, ModelSummary, Settings, SkillInfo } from '@sirus/app-api'

/** What the Skills page needs from the core. */
export interface SkillsApi {
  readonly list: () => Promise<readonly SkillInfo[]>
  readonly create: (body: CreateSkillBody) => Promise<SkillInfo>
}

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
  /** The user's skills, from the core. Absent where there is no core to ask. */
  readonly skillsApi?: SkillsApi | undefined
}
