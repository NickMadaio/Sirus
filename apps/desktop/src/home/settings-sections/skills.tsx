import type { SkillInfo } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { bridge } from '../../ui/bridge.js'
import { PlusIcon } from '../../ui/icons.js'
import { NewSkillCard } from '../new-skill-card.js'
import { abbreviateHome } from '../project-paths.js'
import { disabledSkills, withSkillOn } from '../settings-edit.js'
import { BrokenRow, SkillRow } from '../skill-rows.js'
import { ProjectSkillsGroup } from '../skill-project-group.js'
import { skillsDirLabel } from '../skill-rules.js'
import { useSkillsSource } from '../use-skills-source.js'
import { PrivacyNote, SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

function Empty({ dir }: { readonly dir: string }) {
  return (
    <p class="s-dim sk-empty">
      No skills yet. Drop a folder with a SKILL.md into <span class="sk-path">{dir}</span>, or make
      one here.
    </p>
  )
}

interface ListProps {
  readonly skills: readonly SkillInfo[]
  readonly draft: SectionProps['draft']
  readonly onChange: SectionProps['onChange']
}

function SkillList({ skills, draft, onChange }: ListProps) {
  const off = disabledSkills(draft)
  const usable = skills.filter((skill) => skill.problems === undefined)
  const broken = skills.filter((skill) => skill.problems !== undefined)
  return (
    <>
      {usable.length > 0 && (
        <ul class="sk-list" aria-label="Skills">
          {usable.map((skill) => (
            <SkillRow
              key={`${skill.source}:${skill.name}`}
              skill={skill}
              on={!off.includes(skill.name)}
              onToggle={(on) => {
                onChange(withSkillOn(draft, skill.name, on))
              }}
            />
          ))}
        </ul>
      )}
      {broken.length > 0 && (
        <div class="sk-broken">
          <h4>Couldn&rsquo;t load</h4>
          <ul class="sk-list">
            {broken.map((skill) => (
              <BrokenRow key={`${skill.source}:${skill.name}`} skill={skill} />
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

export function SkillsSection({ draft, onChange, skillsApi }: SectionProps) {
  const { state, reload } = useSkillsSource(skillsApi)
  const [making, setMaking] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  if (skillsApi === undefined) {
    return (
      <SettingsCard title="Not available here">
        <p class="s-dim">Skills need the SIRUS core to be running.</p>
      </SettingsCard>
    )
  }
  const skills = state.status === 'ready' ? state.skills : []
  const projects = state.status === 'ready' ? state.projects : []
  const reveal = bridge().revealFolder
  const dir = state.status === 'ready' ? state.globalDir : null
  return (
    <SettingsCard
      title="Your skills"
      blurb="A skill is a folder with a SKILL.md. SIRUS reads the list and opens one when it fits."
    >
      <div class="sk-actions">
        <button
          type="button"
          class="pill pill-accent"
          aria-expanded={making}
          onClick={() => {
            setNote(null)
            setMaking(true)
          }}
        >
          <PlusIcon size={13} />
          New skill…
        </button>
        {reveal !== undefined && (
          <button
            type="button"
            class="pill pill-quiet"
            disabled={dir === null}
            onClick={() => {
              if (dir === null) return
              reveal(dir).catch(() => {
                setNote('SIRUS could not open the skills folder.')
              })
            }}
          >
            Open skills folder
          </button>
        )}
      </div>
      {making && (
        <NewSkillCard
          onCreate={skillsApi.create}
          onCancel={() => {
            setMaking(false)
          }}
          onCreated={(skill) => {
            setMaking(false)
            setNote(
              `Made ${abbreviateHome(skill.folder)}/SKILL.md. Open it to write the instructions.`,
            )
            reload()
          }}
        />
      )}
      {note !== null && (
        <p class="s-dim sk-note" role="status">
          {note}
        </p>
      )}
      {state.status === 'loading' && <p class="s-dim">Looking for skills…</p>}
      {state.status === 'error' && (
        <p class="s-dim" role="alert">
          SIRUS could not read your skills.{' '}
          <button type="button" class="s-link" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {state.status === 'ready' &&
        (skills.length === 0 ? (
          <Empty dir={skillsDirLabel(dir)} />
        ) : (
          <SkillList skills={skills} draft={draft} onChange={onChange} />
        ))}
      {projects.map((project) => (
        <ProjectSkillsGroup key={project.id} project={project} draft={draft} onChange={onChange} />
      ))}
      <PrivacyNote>
        Skills are plain text on your Mac. SIRUS never runs a script in one without asking.
      </PrivacyNote>
    </SettingsCard>
  )
}
