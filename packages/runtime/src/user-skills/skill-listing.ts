import type { SkillSnapshot } from './skill-store.js'
import type { SkillSource } from './skill-format.js'

/** One skill as a surface lists it. A skill that cannot be used has `problems` and is off. */
export interface SkillListing {
  readonly name: string
  readonly description: string
  readonly source: SkillSource
  readonly folder: string
  readonly enabled: boolean
  readonly problems?: readonly string[]
}

/** Usable skills by name, then the unusable ones with what is wrong with each. */
export function listingOf(snapshot: SkillSnapshot): readonly SkillListing[] {
  const valid = snapshot.skills.map((skill): SkillListing => ({
    name: skill.name,
    description: skill.description,
    source: skill.source,
    folder: skill.folder,
    enabled: !snapshot.disabled.has(skill.name),
  }))
  const broken = snapshot.broken.map((entry): SkillListing => ({
    name: entry.name,
    description: '',
    source: entry.source,
    folder: entry.folder,
    enabled: false,
    problems: entry.problems,
  }))
  return [...valid, ...broken]
}
