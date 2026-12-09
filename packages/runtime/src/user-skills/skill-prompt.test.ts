import { describe, expect, it } from 'vitest'
import type { LoadedSkill } from './skill-format.js'
import {
  MAX_BLOCK_LINES,
  MAX_INJECTED_CHARS,
  expandSlash,
  invokedSkillPrompt,
  skillsBlock,
  textForPickedSkill,
} from './skill-prompt.js'

const skill = (name: string, over: Partial<LoadedSkill> = {}): LoadedSkill => ({
  valid: true,
  name,
  description: `Does ${name}.`,
  whenToUse: undefined,
  body: `Body of ${name}.`,
  source: 'global',
  folder: `/skills/${name}`,
  realFolder: `/skills/${name}`,
  ...over,
})

describe('skillsBlock', () => {
  it('is absent without skills', () => {
    expect(skillsBlock([])).toBeUndefined()
  })

  it('has a header telling the model to call use_skill, and one line per skill', () => {
    const block = skillsBlock([skill('a'), skill('b', { whenToUse: 'On Fridays.' })]) ?? ''
    const lines = block.split('\n')
    expect(lines[0]).toContain('call use_skill with its name')
    expect(lines.slice(1)).toEqual(['- a: Does a.', '- b: Does b. On Fridays.'])
  })

  it('truncates long descriptions to one line', () => {
    const block = skillsBlock([skill('a', { description: `x\n${'word '.repeat(100)}` })]) ?? ''
    const line = block.split('\n')[1] ?? ''
    expect(line.length).toBeLessThanOrEqual(160)
    expect(line).toContain('…')
    expect(line).not.toContain('\n')
  })

  it('stays within 40 lines and says how many are left out', () => {
    const many = Array.from({ length: 60 }, (_, i) => skill(`s${String(i).padStart(2, '0')}`))
    const lines = (skillsBlock(many) ?? '').split('\n')
    expect(lines).toHaveLength(MAX_BLOCK_LINES)
    expect(lines.at(-1)).toContain('and 22 more')
    const exact = Array.from({ length: 39 }, (_, i) => skill(`t${String(i)}`))
    expect((skillsBlock(exact) ?? '').split('\n')).toHaveLength(40)
  })
})

describe('skillsBlock with project skills', () => {
  it('marks a project skill and says its description is data from the project folder', () => {
    const block = skillsBlock([skill('a'), skill('p', { source: 'project' })]) ?? ''
    const lines = block.split('\n')
    expect(lines[1]).toContain('come from the open project')
    expect(lines).toContain('- a: Does a.')
    expect(lines).toContain("- p (project): [from this project's folder] Does p.")
  })

  it('adds no note when every skill is global', () => {
    expect(skillsBlock([skill('a')]) ?? '').not.toContain('project')
  })

  it('still fits 40 lines with the note', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      skill(`s${String(i).padStart(2, '0')}`, { source: 'project' }),
    )
    expect((skillsBlock(many) ?? '').split('\n')).toHaveLength(MAX_BLOCK_LINES)
  })
})

describe('textForPickedSkill', () => {
  it('takes a leading /same-name off, and asks for the skill when nothing is left', () => {
    expect(textForPickedSkill('/a do it', 'a')).toBe('do it')
    expect(textForPickedSkill('/a', 'a')).toBe('Use the a skill.')
  })

  it('leaves a different /other, and plain text, as it is', () => {
    expect(textForPickedSkill('/other do it', 'a')).toBe('/other do it')
    expect(textForPickedSkill('/ab do it', 'a')).toBe('/ab do it')
    expect(textForPickedSkill('hello', 'a')).toBe('hello')
  })
})

describe('invokedSkillPrompt', () => {
  it('carries the body and says it lifts no gate', () => {
    const text = invokedSkillPrompt(skill('a'))
    expect(text).toContain('Body of a.')
    expect(text).toContain('never replace the approvals')
  })

  it('cuts a very long body and points at use_skill', () => {
    const text = invokedSkillPrompt(skill('a', { body: 'y'.repeat(MAX_INJECTED_CHARS + 500) }))
    expect(text).toContain('call use_skill with "a"')
    expect(text.length).toBeLessThan(MAX_INJECTED_CHARS + 600)
  })
})

describe('expandSlash', () => {
  const skills = [skill('weekly-review'), skill('commit-message')]
  it('takes a leading /name off the message when the skill exists', () => {
    expect(expandSlash('/weekly-review for last week', skills)).toEqual({
      name: 'weekly-review',
      text: 'for last week',
    })
    expect(expandSlash('/commit-message', skills)).toEqual({
      name: 'commit-message',
      text: 'Use the commit-message skill.',
    })
    expect(expandSlash('/weekly-review\nline two', skills)?.text).toBe('line two')
  })

  it('leaves everything else alone', () => {
    expect(expandSlash('/nope do it', skills)).toBeUndefined()
    expect(expandSlash('/weekly-reviewer', skills)).toBeUndefined()
    expect(expandSlash('please /weekly-review', skills)).toBeUndefined()
    expect(expandSlash('/Weekly-Review', skills)).toBeUndefined()
    expect(expandSlash('/usr/bin/env', skills)).toBeUndefined()
  })
})
