import type { SkillInfo } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import {
  matchSkills,
  skillNameProblem,
  skillsDirLabel,
  slashQuery,
  stepActive,
  usableSkills,
} from './skill-rules.js'

const skill = (name: string, extra: Partial<SkillInfo> = {}): SkillInfo => ({
  name,
  description: `${name} things`,
  source: 'global',
  folder: `/Users/sam/SIRUS/Skills/${name}`,
  enabled: true,
  trusted: true,
  ...extra,
})

describe('skillNameProblem', () => {
  it('accepts lowercase letters, digits and inner hyphens', () => {
    for (const name of ['a', 'commit-message', '2fa-notes', 'a'.repeat(64)]) {
      expect(skillNameProblem(name)).toBeNull()
    }
  })

  it('explains each way a name can be wrong', () => {
    expect(skillNameProblem('')).toMatch(/name/i)
    expect(skillNameProblem('a'.repeat(65))).toMatch(/64/)
    for (const name of ['Upper', '-lead', 'has space', 'under_score', 'ünï']) {
      expect(skillNameProblem(name)).toMatch(/lowercase/)
    }
  })
})

describe('skill lists', () => {
  it('keeps only skills that are on and valid', () => {
    const list = [
      skill('a'),
      skill('b', { enabled: false }),
      skill('c', { problems: ['no description'] }),
    ]
    expect(usableSkills(list).map((s) => s.name)).toEqual(['a'])
  })

  it('reads the name typed after a slash, and nothing else', () => {
    expect(slashQuery('/')).toBe('')
    expect(slashQuery('/com')).toBe('com')
    expect(slashQuery('/com ')).toBeNull()
    expect(slashQuery('hello /com')).toBeNull()
    expect(slashQuery('')).toBeNull()
  })

  it('matches by prefix', () => {
    const list = [skill('commit-message'), skill('weekly-review')]
    expect(matchSkills(list, 'co').map((s) => s.name)).toEqual(['commit-message'])
    expect(matchSkills(list, '')).toHaveLength(2)
    expect(matchSkills(list, 'x')).toEqual([])
  })

  it('steps through rows and wraps', () => {
    expect(stepActive('ArrowDown', 0, 3)).toBe(1)
    expect(stepActive('ArrowDown', 2, 3)).toBe(0)
    expect(stepActive('ArrowUp', 0, 3)).toBe(2)
    expect(stepActive('ArrowUp', 2, 3)).toBe(1)
    expect(stepActive('ArrowDown', 0, 0)).toBe(0)
  })
})

describe('skills folder', () => {
  it('is the folder the core names, written with ~', () => {
    expect(skillsDirLabel('/Users/sam/SIRUS/Skills')).toBe('~/SIRUS/Skills')
  })

  it('falls back to the default until the core has said', () => {
    expect(skillsDirLabel(null)).toBe('~/SIRUS/Skills')
    expect(skillsDirLabel('')).toBe('~/SIRUS/Skills')
  })
})

describe('usableSkills', () => {
  it('leaves out skills that are off, broken or not trusted', () => {
    const list = [
      skill('a'),
      skill('off', { enabled: false }),
      skill('bad', { problems: ['x'] }),
      skill('p', { source: 'project', trusted: false }),
    ]
    expect(usableSkills(list).map((s) => s.name)).toEqual(['a'])
  })
})
