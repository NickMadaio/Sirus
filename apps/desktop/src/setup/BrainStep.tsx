import type { AppClient } from '@sirus/app-api'
import { BrainFinder } from '../brain/BrainFinder.js'

/** Step 2: SIRUS finds the brain itself, or the user picks a folder or creates one. */
export function BrainStep({ client }: { readonly client: AppClient }) {
  return <BrainFinder setup={client.setup} />
}
