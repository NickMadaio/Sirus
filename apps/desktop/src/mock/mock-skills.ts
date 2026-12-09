import {
  AppApiError,
  type CreateSkillBody,
  type SkillInfo,
  type SkillsResponse,
} from '@sirus/app-api'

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
    trusted: true,
  },
  {
    name: 'weekly-review',
    description:
      "Summarize the week's notes into a short review. Use on Fridays or when asked for a weekly review.",
    source: 'global',
    folder: `${GLOBAL_DIR}/weekly-review`,
    enabled: true,
    trusted: true,
  },
  {
    name: 'broken-skill',
    description: '',
    source: 'global',
    folder: `${GLOBAL_DIR}/broken-skill`,
    enabled: false,
    trusted: true,
    problems: ['description is missing.'],
  },
]

/** A project's skill: listed either way, but only usable once the project is trusted. */
const projectSample = (trusted: boolean): SkillInfo => ({
  name: 'release-checklist',
  description: "Walk through this project's release checklist before tagging a version.",
  source: 'project',
  folder: '/Users/you/SIRUS/Site/.sirus/skills/release-checklist',
  enabled: trusted,
  trusted,
  ...(trusted ? {} : { problems: ["Comes from this project's folder. Trust it to use it."] }),
})

export interface MockSkills {
  list(projectId?: string): SkillsResponse
  create(body: CreateSkillBody): SkillInfo
}

/** The preview's skills. `disabled` and `trusted` follow the settings the preview holds. */
export function createMockSkills(
  disabled: () => readonly string[],
  trusted: () => readonly string[] = () => [],
): MockSkills {
  let made: readonly SkillInfo[] = []
  const withState = (skill: SkillInfo): SkillInfo =>
    skill.problems === undefined ? { ...skill, enabled: !disabled().includes(skill.name) } : skill
  return {
    list(projectId) {
      const extra =
        projectId === undefined || projectId === 'general'
          ? []
          : [projectSample(trusted().includes(projectId))]
      const all = [...SAMPLES.filter((skill) => skill.problems === undefined), ...made, ...extra]
      const broken = SAMPLES.filter((skill) => skill.problems !== undefined)
      const skills = [...all.sort((a, b) => (a.name < b.name ? -1 : 1)).map(withState), ...broken]
      return { globalDir: GLOBAL_DIR, skills }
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
        trusted: true,
      }
      made = [...made, skill]
      return skill
    },
  }
}
