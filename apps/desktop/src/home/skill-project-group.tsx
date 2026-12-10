import type { SkillInfo } from '@sirus/app-api'
import {
  disabledSkills,
  trustedProjects,
  withProjectTrusted,
  withSkillOn,
} from './settings-edit.js'
import type { SectionProps } from './settings-sections/types.js'
import { BrokenRow, SkillRow } from './skill-rows.js'
import type { ProjectSkills } from './use-skills-source.js'

interface Props {
  readonly project: ProjectSkills
  readonly draft: SectionProps['draft']
  readonly onChange: SectionProps['onChange']
}

/** A skill the draft trust would make usable: only the trust held it back. */
const waitsForTrust = (skill: SkillInfo): boolean => !skill.trusted && skill.description !== ''

/**
 * One project's own skills, behind a "Trust skills from <project>" switch. Trusting is a draft
 * setting like the rest: it takes effect on Save. Skills of an untrusted project are listed but
 * not offered a switch, and say why.
 */
export function ProjectSkillsGroup({ project, draft, onChange }: Props) {
  const trusted = trustedProjects(draft).includes(project.id)
  const off = disabledSkills(draft)
  const shown = project.skills.filter(
    (skill) => trusted && (skill.problems === undefined || waitsForTrust(skill)),
  )
  const rest = project.skills.filter((skill) => !shown.includes(skill))
  return (
    <section class="sk-project" aria-label={project.name}>
      <div
        class="sk-project-head sk-row-toggle"
        onClick={() => {
          onChange(withProjectTrusted(draft, project.id, !trusted))
        }}
      >
        <h4>{project.name}</h4>
        <button
          type="button"
          role="switch"
          class={trusted ? 'switch switch-on sk-switch' : 'switch sk-switch'}
          aria-checked={trusted}
          aria-label={`Trust skills from ${project.name}`}
        />
      </div>
      {shown.length > 0 && (
        <ul class="sk-list" aria-label={`${project.name} skills`}>
          {shown.map((skill) => (
            <SkillRow
              key={skill.name}
              skill={skill}
              on={!off.includes(skill.name)}
              onToggle={(on) => {
                onChange(withSkillOn(draft, skill.name, on))
              }}
            />
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <ul class="sk-list">
          {rest.map((skill) => (
            <BrokenRow key={skill.name} skill={skill} />
          ))}
        </ul>
      )}
    </section>
  )
}
