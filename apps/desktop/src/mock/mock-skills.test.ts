import { describe, expect, it } from 'vitest'
import { createMockSkills } from './mock-skills.js'

describe('mock skills', () => {
  it('lists the samples, with the invalid one last and carrying its problem', () => {
    const list = createMockSkills(() => []).list()
    expect(list.map((skill) => skill.name)).toEqual([
      'commit-message',
      'weekly-review',
      'broken-skill',
    ])
    expect(list.at(-1)).toMatchObject({ enabled: false, problems: ['description is missing.'] })
  })

  it('adds the project sample only for a project', () => {
    const skills = createMockSkills(() => [])
    expect(skills.list('general').map((s) => s.name)).not.toContain('release-checklist')
    expect(skills.list('proj_1').find((s) => s.name === 'release-checklist')?.source).toBe(
      'project',
    )
  })

  it('follows the disabled names and never turns a broken skill on', () => {
    const list = createMockSkills(() => ['weekly-review', 'broken-skill']).list()
    expect(list.find((s) => s.name === 'weekly-review')?.enabled).toBe(false)
    expect(list.find((s) => s.name === 'commit-message')?.enabled).toBe(true)
    expect(list.find((s) => s.name === 'broken-skill')?.enabled).toBe(false)
  })

  it('creates a skill and refuses a taken name', () => {
    const skills = createMockSkills(() => [])
    const made = skills.create({ name: 'new-one', description: 'd' })
    expect(made).toMatchObject({ source: 'global', enabled: true })
    expect(skills.list().map((s) => s.name)).toContain('new-one')
    expect(() => skills.create({ name: 'new-one', description: 'd' })).toThrow(/already exists/)
    expect(() => skills.create({ name: 'weekly-review', description: 'd' })).toThrow(
      /already exists/,
    )
  })
})
