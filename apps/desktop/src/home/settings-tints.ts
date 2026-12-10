import type { PageId } from './settings-pages.js'

/** The per-skill palette, by the token that holds each r g b triple. */
const TINTS = {
  chat: 'var(--skill-chat-rgb)',
  code: 'var(--skill-code-rgb)',
  research: 'var(--skill-research-rgb)',
  computer: 'var(--skill-computer-rgb)',
  lilac: 'var(--skill-lilac-rgb)',
} as const

type Tint = keyof typeof TINTS

const PAGE_TINT: Readonly<Record<PageId, Tint>> = {
  shortcut: 'chat',
  models: 'lilac',
  quit: 'computer',
  folders: 'code',
  brain: 'lilac',
  skills: 'code',
  permissions: 'code',
  computer: 'computer',
  access: 'computer',
  search: 'research',
  notifications: 'chat',
  setup: 'chat',
  about: 'chat',
}

/** The tint a settings page wears: an `rgb(var(...))` triple to set as `--page-rgb`. */
export function pageTint(id: PageId): string {
  return TINTS[PAGE_TINT[id]]
}
