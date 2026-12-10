import type { SkillInfo } from '@sirus/app-api'
import { SparkleIcon } from '../ui/icons.js'

const BADGES: Readonly<Record<SkillInfo['source'], string>> = {
  global: 'Yours',
  project: 'Project',
}

interface RowProps {
  readonly skill: SkillInfo
  readonly on: boolean
  readonly onToggle: (on: boolean) => void
}

/** One skill: name, a description clamped to two lines, where it comes from, and a switch. */
export function SkillRow({ skill, on, onToggle }: RowProps) {
  return (
    <li
      class="sk-row sk-row-toggle"
      onClick={() => {
        onToggle(!on)
      }}
    >
      <span class="s-tile sk-tile">
        <SparkleIcon size={15} />
      </span>
      <div class="sk-text">
        <div class="sk-line">
          <span class="sk-name">{skill.name}</span>
          <span class={`sk-badge sk-badge-${skill.source}`}>{BADGES[skill.source]}</span>
        </div>
        <p class="sk-desc" title={skill.description}>
          {skill.description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        class={on ? 'switch switch-on sk-switch' : 'switch sk-switch'}
        aria-checked={on}
        aria-label={skill.name}
      />
    </li>
  )
}

/** A skill that could not load: its name and what is wrong, quietly. */
export function BrokenRow({ skill }: { readonly skill: SkillInfo }) {
  return (
    <li class="sk-row sk-row-broken">
      <div class="sk-text">
        <span class="sk-name">{skill.name}</span>
        <ul class="sk-problems">
          {(skill.problems ?? []).map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      </div>
    </li>
  )
}
