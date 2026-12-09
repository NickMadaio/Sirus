import type { BRAIN_ROUTES, BrainNotesQuery } from '@sirus/app-api'
import type { BrainService } from './brain-service.js'
import type { Handler } from './handlers.js'

type BrainRouteName = keyof typeof BRAIN_ROUTES

/** The brain viewer routes. The server has already parsed each query with its schema. */
export function createBrainHandlers(brain: BrainService): Record<BrainRouteName, Handler> {
  const pathOf = (query: unknown): string => (query as { path: string }).path
  return {
    brain: () => brain.summary(),
    brainNotes: (input) => brain.notes(input.query as BrainNotesQuery),
    brainNote: (input) => brain.note(pathOf(input.query)),
    brainBacklinks: (input) => brain.backlinks(pathOf(input.query)),
  }
}
