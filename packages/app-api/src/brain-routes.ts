import type { Route } from './routes.js'
import {
  BrainBacklinksSchema,
  BrainNoteQuerySchema,
  BrainNoteSchema,
  BrainNotesQuerySchema,
  BrainNotesSchema,
  BrainSummarySchema,
} from './brain-schemas.js'

/** The brain viewer: read-only. Nothing here can change a note. */
export const BRAIN_ROUTES = {
  brain: { method: 'GET', path: '/api/brain', response: BrainSummarySchema },
  brainNotes: {
    method: 'GET',
    path: '/api/brain/notes',
    query: BrainNotesQuerySchema,
    response: BrainNotesSchema,
  },
  brainNote: {
    method: 'GET',
    path: '/api/brain/note',
    query: BrainNoteQuerySchema,
    response: BrainNoteSchema,
  },
  brainBacklinks: {
    method: 'GET',
    path: '/api/brain/backlinks',
    query: BrainNoteQuerySchema,
    response: BrainBacklinksSchema,
  },
} as const satisfies Record<string, Route>
