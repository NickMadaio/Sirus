export type PageId =
  | 'shortcut'
  | 'models'
  | 'quit'
  | 'folders'
  | 'brain'
  | 'skills'
  | 'permissions'
  | 'computer'
  | 'access'
  | 'search'
  | 'notifications'
  | 'setup'
  | 'about'

export interface PageInfo {
  readonly id: PageId
  readonly label: string
  readonly title: string
  readonly blurb: string
  /** Only shown inside the desktop app. */
  readonly shellOnly?: true
}

export interface PageGroup {
  readonly label: string
  readonly pages: readonly PageInfo[]
}

const SHORTCUT_PAGE: PageInfo = {
  id: 'shortcut',
  label: 'Shortcut',
  title: 'Shortcut and chat bar',
  blurb: 'Open the chat bar from anywhere on your Mac.',
}

export const PAGE_GROUPS: readonly PageGroup[] = [
  {
    label: 'App',
    pages: [
      SHORTCUT_PAGE,
      {
        id: 'models',
        label: 'Models',
        title: 'Choose your models',
        blurb: 'Pick what answers, and which model does which job.',
      },
      {
        id: 'quit',
        label: 'Quitting',
        title: 'When you quit',
        blurb: 'Decide what happens to the model SIRUS loaded.',
        shellOnly: true,
      },
    ],
  },
  {
    label: 'Personalization',
    pages: [
      {
        id: 'folders',
        label: 'Workspace folders',
        title: 'Workspace folders',
        blurb: 'The places SIRUS is allowed to work in.',
      },
      {
        id: 'brain',
        label: 'Brain',
        title: 'Brain',
        blurb: 'The notes SIRUS remembers between chats.',
      },
      {
        id: 'skills',
        label: 'Skills',
        title: 'Skills',
        blurb: 'Instructions you write once and SIRUS follows when they fit.',
      },
      {
        id: 'permissions',
        label: 'Permissions',
        title: 'Permissions',
        blurb: 'Decide how much SIRUS asks before it acts.',
      },
      {
        id: 'computer',
        label: 'Computer use',
        title: 'Computer use',
        blurb: 'Let SIRUS look at your screen and use apps for you.',
      },
      {
        id: 'access',
        label: 'Permissions & access',
        title: 'Permissions & access',
        blurb: 'The macOS permissions SIRUS can use, and where to turn each one on.',
      },
      {
        id: 'search',
        label: 'Web search',
        title: 'Web search',
        blurb: 'Where SIRUS looks things up.',
      },
    ],
  },
  {
    label: 'Support',
    pages: [
      {
        id: 'notifications',
        label: 'Notifications',
        title: 'Notifications',
        blurb: 'Hear from SIRUS when a chat needs you.',
      },
      {
        id: 'setup',
        label: 'Setup',
        title: 'Setup',
        blurb: 'Walk through first-run setup again.',
      },
      {
        id: 'about',
        label: 'About',
        title: 'About SIRUS',
        blurb: 'Version and what SIRUS is.',
      },
    ],
  },
]

/** Pure: the groups to show, without the pages that need the desktop app when there is none. */
export function visibleGroups(inShell: boolean): readonly PageGroup[] {
  return PAGE_GROUPS.map((group) => ({
    ...group,
    pages: group.pages.filter((page) => inShell || page.shellOnly !== true),
  }))
}

export function pageInfo(id: PageId): PageInfo {
  const all = PAGE_GROUPS.flatMap((group) => group.pages)
  return all.find((page) => page.id === id) ?? SHORTCUT_PAGE
}
