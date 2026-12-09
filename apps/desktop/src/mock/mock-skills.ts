import { AppApiError, type CreateSkillBody, type SkillInfo } from '@sirus/app-api'

const GLOBAL_DIR = '/Users/you/SIRUS/Skills'

/** A few skills for the preview: two good ones, one only a project has, and one that is broken. */
const SAMPLES: readonly SkillInfo[] = [
  {
    name: 'commit-message',
    description:
      'Write a conventional commit message from a diff. Use when asked for a commit message.',
    source: 'global',
    folder: `${GLOBAL_DIR}/commit-message`,
    enabled: true,
  },
  {
    name: 'weekly-review',
    description:
      "Summarize the week's notes into a short review. Use on Fridays or when asked for a weekly review.",
    source: 'global',
    folder: `${GLOBAL_DIR}/weekly-review`,
    enabled: true,
  },
  {
    name: 'broken-skill',
    description: '',
    source: 'global',
    folder: `${GLOBAL_DIR}/broken-skill`,
    enabled: false,
    problems: ['description is missing.'],
  },
]

const PROJECT_SAMPLE: SkillInfo = {
  name: 'release-checklist',
  description: "Walk through this project's release checklist before tagging a version.",
  source: 'project',
  folder: '/Users/you/SIRUS/Site/.sirus/skills/release-checklist',
  enabled: true,
}

export interface MockSkills {
  list(projectId?: string): readonly SkillInfo[]
  create(body: CreateSkillBody): SkillInfo
}

/** The preview's skills. `disabled` follows the settings the preview holds. */
export function createMockSkills(disabled: () => readonly string[]): MockSkills {
  let made: readonly SkillInfo[] = []
  const withState = (skill: SkillInfo): SkillInfo =>
    skill.problems === undefined ? { ...skill, enabled: !disabled().includes(skill.name) } : skill
  return {
    list(projectId) {
      const extra = projectId === undefined || projectId === 'general' ? [] : [PROJECT_SAMPLE]
      const all = [...SAMPLES.filter((skill) => skill.problems === undefined), ...made, ...extra]
      const broken = SAMPLES.filter((skill) => skill.problems !== undefined)
      return [...all.sort((a, b) => (a.name < b.name ? -1 : 1)).map(withState), ...broken]
    },
    create(body) {
      const taken = [...SAMPLES, ...made].some((skill) => skill.name === body.name)
      if (taken) {
        throw new AppApiError('conflict', `A skill named "${body.name}" already exists.`, 409)
      }
      const skill: SkillInfo = {
        name: body.name,
        description: body.description,
        source: 'global',
        folder: `${GLOBAL_DIR}/${body.name}`,
        enabled: true,
      }
      made = [...made, skill]
      return skill
    },
  }
}
