import type { SetupService } from '@sirus/setup'
import type { Style } from '../render/style.js'
import type { Prompter } from './prompter.js'

/** What every setup step gets: the service, the terminal, and the user's choices. */
export interface StepContext extends Prompter {
  readonly service: SetupService
  readonly style: Style
  /** Run a normal chat turn (the last step offers one). Returns the exit code. */
  readonly runChat: (question: string) => Promise<number>
}
