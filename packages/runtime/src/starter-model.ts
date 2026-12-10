import { SirusError, type ModelInfo } from '@sirus/contracts'
import type { LoadAssessment } from './model-loader.js'

/** The turn named no model and none is loaded: something has to be offered. */
export class NoModelChosenError extends SirusError {
  constructor() {
    super(
      'model_not_found',
      'No model was chosen and none is loaded. Name a model, or set a default.',
    )
    this.name = 'NoModelChosenError'
  }
}

export interface StarterInput {
  readonly roster: readonly ModelInfo[]
  /** The model the user assigned to the turn's role, if any. */
  readonly roleModel: string | undefined
  /** SIRUS's built-in model. */
  readonly builtinModel: string | undefined
  readonly isChatModel: (name: string) => Promise<boolean>
  readonly assess: (name: string) => Promise<LoadAssessment>
}

/** Role model, then the built-in model, then the smallest chat model: installed names only, once each. */
function candidateOrder(input: StarterInput): readonly string[] {
  const bySize = [...input.roster].sort((a, b) => a.sizeBytes - b.sizeBytes).map((m) => m.name)
  const wanted = [input.roleModel, input.builtinModel].flatMap((name) => (name ? [name] : []))
  const names = [...wanted, ...bySize].filter((name) => input.roster.some((m) => m.name === name))
  return [...new Set(names)]
}

/** The first candidate that is a chat model and fits in memory now; undefined when none does. */
export async function chooseStarter(input: StarterInput): Promise<string | undefined> {
  for (const name of candidateOrder(input)) {
    if (!(await input.isChatModel(name).catch(() => false))) continue
    const found = await input.assess(name).catch(() => undefined)
    if (found?.fit.fits === true) return name
  }
  return undefined
}

/** What to tell the user when no model could be offered: nothing installed, or nothing fits. */
export function noStarterError(installedCount: number): SirusError {
  const message =
    installedCount === 0
      ? "No models are installed yet. Get SIRUS's built-in model in Settings › Models (or run `sirus setup`), or run `ollama pull <model>`."
      : "No model fits in memory right now. Free some memory, or get SIRUS's built-in model in Settings › Models (or run `sirus setup`)."
  return new SirusError('model_not_found', message)
}
