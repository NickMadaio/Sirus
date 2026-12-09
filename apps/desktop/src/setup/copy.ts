import type { SetupStep } from '@sirus/app-api'

/** The words on each setup screen. Nothing here names a person, a machine or a model. */
export const STEP_COPY: Readonly<
  Record<SetupStep, { readonly title: string; readonly blurb: string }>
> = {
  models: {
    title: 'Models',
    blurb:
      'SIRUS runs on models that live on your computer. It looks for a runtime and the models you already have.',
  },
  brain: {
    title: 'Brain',
    blurb:
      'The brain is a folder of notes that SIRUS reads and adds to, so it can remember across chats. It is plain files you own.',
  },
  search: {
    title: 'Search',
    blurb:
      'To research, SIRUS needs a way to search the web. A private SearXNG on your machine is best; without one it falls back to a keyless search.',
  },
  accounts: {
    title: 'Accounts',
    blurb: 'Every account is off until you set it up. Nothing is signed in for you.',
  },
  permissions: {
    title: 'Permissions',
    blurb:
      'If you let SIRUS use apps on your computer, here is what it can reach and what it never will.',
  },
  done: {
    title: 'Try it',
    blurb:
      'One short research question shows a whole turn: SIRUS plans, searches, reads and answers with sources.',
  },
}

export const SCAN_TEXT =
  'SIRUS can look for an existing brain in your Documents folder, two levels deep. ' +
  'On a Mac the system may ask whether SIRUS can read Documents, so it only looks when you press the button.'

export const BRAIN_MODES = [
  { id: 'create', label: 'Create a new brain', field: 'Where should it go?' },
  { id: 'adopt', label: 'Use a folder of notes I already have', field: 'Which folder?' },
  { id: 'locate', label: 'Point to a brain SIRUS did not find', field: 'Where is it?' },
] as const

export const PROBE_NOTE =
  'Probing learns what each model can do. SIRUS only probes models that are already loaded. To probe another one, you will be asked first.'

export const DOWNLOAD_NOTE =
  'SIRUS never downloads a model on its own. Copy a command and run it in a terminal when you want one.'
