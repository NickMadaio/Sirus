import type { Skill } from '@sirus/app-api'
import type { ComponentChildren } from 'preact'

export interface SkillMeta {
  readonly label: string
  readonly hint: string
  readonly placeholder: string
}

export const SKILL_META: Readonly<Record<Skill, SkillMeta>> = {
  auto: {
    label: 'Auto',
    hint: 'SIRUS picks the right approach',
    placeholder: 'Ask SIRUS anything',
  },
  chat: {
    label: 'Chat',
    hint: 'Talk it through, no tools',
    placeholder: 'Talk it through with SIRUS',
  },
  research: {
    label: 'Research',
    hint: 'Search and read, then report back',
    placeholder: 'What should SIRUS find out?',
  },
  code: {
    label: 'Code',
    hint: 'Read and change files in a project',
    placeholder: 'Describe the change you want',
  },
  computer: {
    label: 'Computer',
    hint: 'Work with apps on your Mac',
    placeholder: 'What should SIRUS do on your Mac?',
  },
}

function Glyph({ children }: { readonly children: ComponentChildren }) {
  return (
    <svg
      class="skill-icon"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

const ICONS: Readonly<Record<Skill, () => preact.JSX.Element>> = {
  auto: () => (
    <Glyph>
      <path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l1.6 1.6M10.4 10.4 12 12M12 4l-1.6 1.6M5.6 10.4 4 12" />
    </Glyph>
  ),
  chat: () => (
    <Glyph>
      <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h7A1.5 1.5 0 0 1 13 4.5v5a1.5 1.5 0 0 1-1.5 1.5H8l-3 2.5V11h-.5A1.5 1.5 0 0 1 3 9.5z" />
    </Glyph>
  ),
  research: () => (
    <Glyph>
      <circle cx="7" cy="7" r="4.2" />
      <path d="M10.3 10.3 13.5 13.5" />
    </Glyph>
  ),
  code: () => (
    <Glyph>
      <path d="M6 4.5 2.5 8 6 11.5M10 4.5 13.5 8 10 11.5" />
    </Glyph>
  ),
  computer: () => (
    <Glyph>
      <rect x="2.5" y="3" width="11" height="7.5" rx="1.4" />
      <path d="M6 13.5h4M8 10.5v3" />
    </Glyph>
  ),
}

export function SkillIcon({ skill }: { readonly skill: Skill }) {
  return ICONS[skill]()
}
