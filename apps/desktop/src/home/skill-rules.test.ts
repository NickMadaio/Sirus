import type { SkillInfo } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import {
  matchSkills,
  readSlash,
  skillNameProblem,
  skillsDirLabel,
  skillsDirOf,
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

describe('readSlash', () => {
  const list = [skill('commit-message')]

  it('turns /name and the words after it into a skill and a message', () => {
    expect(readSlash('/commit-message for the diff', list)).toEqual({
      text: 'for the diff',
      userSkill: 'commit-message',
    })
  })

  it('gives a bare /name a short request', () => {
    expect(readSlash(' /commit-message ', list)).toEqual({
      text: 'Use the commit-message skill.',
      userSkill: 'commit-message',
    })
  })

  it('leaves everything else alone', () => {
    expect(readSlash('/unknown hello', list)).toEqual({ text: '/unknown hello' })
    expect(readSlash('hello /commit-message', list)).toEqual({ text: 'hello /commit-message' })
  })
})

describe('skills folder', () => {
  it('is the parent of a user skill, written with ~', () => {
    const list = [skill('a')]
    expect(skillsDirOf(list)).toBe('/Users/sam/SIRUS/Skills')
    expect(skillsDirLabel(list)).toBe('~/SIRUS/Skills')
  })

  it('ignores project skills, and falls back to the default', () => {
    const project = skill('p', { source: 'project', folder: '/code/app/.sirus/skills/p' })
    expect(skillsDirOf([project])).toBeNull()
    expect(skillsDirLabel([])).toBe('~/SIRUS/Skills')
  })

  it('reads a Windows folder too', () => {
    const win = skill('a', { folder: 'C:\\Users\\sam\\SIRUS\\Skills\\a' })
    expect(skillsDirOf([win])).toBe('C:\\Users\\sam\\SIRUS\\Skills')
  })
})
