/** Words used by `sirus setup`. Nothing here names a person, a machine or a model. */
export const PROBE_NOTE =
  'Probing learns what each model can do. SIRUS only probes models that are already loaded unless you say yes to loading one.'

export const DOWNLOAD_NOTE =
  'SIRUS never downloads a model on its own. Run a command above in a terminal when you want one.'

export const STEP_INTRO = {
  models: 'Models: find a runtime and the models you already have.',
  brain: 'Brain: a folder of notes SIRUS reads and adds to, so it can remember across chats.',
  search: 'Search: how SIRUS looks things up on the web.',
  accounts: 'Accounts: every one is off until you set it up.',
  permissions: 'Permissions: what SIRUS may reach if you let it use apps on this computer.',
  done: 'Try it: one short research question shows a whole turn.',
} as const
