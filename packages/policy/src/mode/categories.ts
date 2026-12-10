import type { SideEffects } from '@sirus/contracts'
import type { Part } from '../risk.js'
import type { CallCategory } from './apply.js'

/** The tools whose category the effects of a call cannot tell. */
const BY_NAME: Readonly<Record<string, CallCategory>> = {
  // Reading the web and pages.
  web_search: 'read',
  read_page: 'read',
  social_search: 'read',
  browser_open: 'read',
  browser_snapshot: 'read',
  browser_read: 'read',
  browser_back: 'read',
  // Memory and skills, read only.
  recall: 'read',
  read_note: 'read',
  read_skill_file: 'read',
  use_skill: 'read',
  // Local files and awareness.
  read_file: 'read',
  list_dir: 'read',
  search_files: 'read',
  find_files: 'read',
  read_document: 'read',
  running_apps: 'read',
  front_app: 'read',
  system_status: 'read',
  // Changes.
  write_file: 'file-change',
  edit_file: 'file-change',
  delete_paths: 'file-change',
  run_shell: 'shell',
  browser_click: 'browser-send',
  browser_type: 'browser-send',
  browser_select: 'browser-send',
  remember: 'memory-add',
  update_note: 'memory-edit',
  // The computer kit, and the hand-off to it from chat.
  use_computer: 'computer',
  computer_snapshot: 'computer-read',
  computer_look: 'computer-read',
  look_at_screen: 'computer-read',
  // Built-in tools with no effect on anything. Harmless is an allowlist: an unknown tool is not.
  computer_wait: 'harmless',
  get_time: 'harmless',
  calculate: 'harmless',
  delegate: 'harmless',
  session_lookup: 'harmless',
}

const CHANGING = new Set(['write', 'delete', 'move', 'copy', 'permissions'])

export interface Classified {
  readonly category: CallCategory
  /** The call touches something no mode may lift: secrets, anywhere outside the project, or what SIRUS cannot read. */
  readonly guarded: boolean
}

function changesFiles(parts: readonly Part[]): boolean {
  return parts.some((part) => part.effects.some((effect) => CHANGING.has(effect.kind)))
}

function categoryOf(name: string, parts: readonly Part[]): CallCategory {
  const known = BY_NAME[name]
  if (known !== undefined) return known
  if (name.startsWith('computer_')) return 'computer'
  if (changesFiles(parts)) return 'file-change'
  return 'other'
}

/** Whether a part was asked about by the user's own rule, reads a secret, changes anything outside the project, or could not be read. */
function isGuardedPart(part: Part): boolean {
  if (part.sensitive || part.askedByRule === true) return true
  if (part.tier === 'confirm' && !part.liftable) return true
  return part.effects.some(
    (effect) =>
      effect.kind === 'read-sensitive' ||
      (CHANGING.has(effect.kind) && effect.paths.some((entry) => entry.zone !== 'workspace')),
  )
}

/**
 * Which category a call falls in, and whether it is guarded. `parts` are the gate's own findings
 * for the call (`assess(...).parts`): they say what a shell command or a file tool would touch.
 */
export function classifyCall(
  name: string,
  _sideEffects: SideEffects,
  parts: readonly Part[],
): Classified {
  return { category: categoryOf(name, parts), guarded: parts.some(isGuardedPart) }
}
