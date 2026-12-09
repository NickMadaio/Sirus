import { UNTRUSTED_PROJECT_MESSAGE, type ScanEntry, type SkillSource } from './skill-format.js'
import type { SkillSnapshot } from './skill-store.js'

/** One skill as a surface lists it. A skill that cannot be used has `problems` and is off. */
export interface SkillListing {
  readonly name: string
  readonly description: string
  readonly source: SkillSource
  readonly folder: string
  readonly enabled: boolean
  /** False for a project's skill while the project is not trusted for skills. */
  readonly trusted: boolean
  readonly problems?: readonly string[]
}

/** Every skill, and where the global ones live (made when it is not there yet). */
export interface SkillList {
  readonly globalDir: string
  readonly skills: readonly SkillListing[]
}

const setAside = (entry: ScanEntry): SkillListing => ({
  name: entry.name,
  description: entry.valid ? entry.description : '',
  source: entry.source,
  folder: entry.folder,
  enabled: false,
  trusted: false,
  problems: [UNTRUSTED_PROJECT_MESSAGE],
})

/** Usable skills by name, then the unusable ones with what is wrong with each. */
export function listingOf(snapshot: SkillSnapshot): readonly SkillListing[] {
  const valid = snapshot.skills.map((skill): SkillListing => ({
    name: skill.name,
    description: skill.description,
    source: skill.source,
    folder: skill.folder,
    enabled: !snapshot.disabled.has(skill.name),
    trusted: true,
  }))
  const broken = snapshot.broken.map((entry): SkillListing => ({
    name: entry.name,
    description: '',
    source: entry.source,
    folder: entry.folder,
    enabled: false,
    trusted: true,
    problems: entry.problems,
  }))
  return [...valid, ...broken, ...snapshot.untrusted.map(setAside)]
}
