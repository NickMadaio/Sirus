import { describe, expect, it } from 'vitest'
import { FAKE_ENV } from './__fixtures__/env.js'
import {
  applyRules,
  NO_RULES,
  parseRuleLayers,
  ruleMatches,
  type Rule,
  type RuleLayers,
  type RuleSubject,
} from './rules.js'

const env = FAKE_ENV
const layers = (patch: Partial<RuleLayers>): RuleLayers => ({ ...NO_RULES, ...patch })
const allow = (match: Rule['match']): Rule => ({ match, tier: 'auto' })
const ask = (match: Rule['match']): Rule => ({ match, tier: 'confirm' })
const block = (match: Rule['match'], note?: string): Rule => ({
  match,
  tier: 'deny',
  ...(note === undefined ? {} : { note }),
})
const git: RuleSubject = { tool: 'shell', command: 'git commit -m x', paths: [] }

describe('ruleMatches', () => {
  it.each([
    [{ command: 'git commit' }, git, true],
    [{ command: 'git commit -m x' }, git, true],
    [{ command: 'git *' }, git, true],
    [{ command: 'git commit -m *' }, git, true],
    [{ command: 'git' }, git, true],
    [{ command: 'gi' }, git, false],
    [{ command: 'git push' }, git, false],
    [{ command: 'git commit' }, { tool: 'shell', paths: [] }, false],
    [{ tool: 'shell' }, git, true],
    [{ tool: 'sh*' }, git, true],
    [{ tool: 'write_file' }, git, false],
    [{ tool: 'shell', command: 'git commit' }, git, true],
    [{ tool: 'other', command: 'git commit' }, git, false],
    [
      { pathGlob: '/Users/tester/project/**' },
      { tool: 't', paths: ['/Users/tester/project/a/b.ts'] },
      true,
    ],
    [
      { pathGlob: '/Users/tester/project/*' },
      { tool: 't', paths: ['/Users/tester/project/a/b.ts'] },
      false,
    ],
    [{ pathGlob: '~/project/**' }, { tool: 't', paths: ['/Users/tester/project/a'] }, true],
    [{ pathGlob: '/x/**' }, { tool: 't', paths: [] }, false],
    [{ pathGlob: '/x/[ab]?.ts' }, { tool: 't', paths: ['/x/a1.ts'] }, true],
    [{ pathGlob: '/x/[!ab]?.ts' }, { tool: 't', paths: ['/x/a1.ts'] }, false],
    [{ pathGlob: '/x/**' }, { tool: 't', paths: ['/x/a', '/y/b'] }, false],
  ] as const)('%j matches %j: %s', (match, subject, expected) => {
    expect(ruleMatches(allow(match), subject, env)).toBe(expected)
  })

  it('a deny or confirm rule triggers on any path; an allow must cover all of them', () => {
    const subject = { tool: 't', paths: ['/x/a', '/y/b'] }
    expect(ruleMatches(block({ pathGlob: '/x/**' }), subject, env)).toBe(true)
    expect(ruleMatches(ask({ pathGlob: '/x/**' }), subject, env)).toBe(true)
    expect(ruleMatches(allow({ pathGlob: '/x/**' }), subject, env)).toBe(false)
  })

  it('does not choke on glob characters in command text', () => {
    expect(
      ruleMatches(allow({ command: 'echo [a' }), { tool: 's', command: 'echo [a', paths: [] }, env),
    ).toBe(true)
    expect(
      ruleMatches(allow({ command: 'a.c' }), { tool: 's', command: 'abc', paths: [] }, env),
    ).toBe(false)
  })
})

describe('applyRules: layering', () => {
  const confirmBase = { tier: 'confirm', liftable: true } as const
  const autoBase = { tier: 'auto', liftable: true } as const
  const denyBase = { tier: 'deny', liftable: false } as const
  const opts = { env }

  const table: readonly (readonly [
    string,
    typeof confirmBase | typeof denyBase,
    Partial<RuleLayers>,
    string,
  ])[] = [
    ['no rules leave the tier alone', confirmBase, {}, 'confirm'],
    [
      'a user allow lifts confirm to auto',
      confirmBase,
      { user: [allow({ command: 'git commit' })] },
      'auto',
    ],
    [
      'a session grant lifts confirm to auto',
      confirmBase,
      { session: [allow({ command: 'git commit' })] },
      'auto',
    ],
    [
      'a project allow does not lift',
      confirmBase,
      { project: [allow({ command: 'git commit' })] },
      'confirm',
    ],
    [
      'a deny rule wins over an allow in another layer',
      confirmBase,
      { user: [allow({ command: 'git commit' })], project: [block({ command: 'git commit' })] },
      'deny',
    ],
    [
      'a deny rule in the same layer wins too',
      confirmBase,
      { user: [allow({ command: 'git *' }), block({ command: 'git commit' })] },
      'deny',
    ],
    [
      'a confirm rule beats an allow',
      confirmBase,
      { user: [allow({ command: 'git commit' }), ask({ command: 'git commit' })] },
      'confirm',
    ],
    [
      'a project confirm rule makes an auto call ask',
      autoBase as never,
      { project: [ask({ command: 'git commit' })] },
      'confirm',
    ],
    [
      'a deny rule stops an auto call',
      autoBase as never,
      { user: [block({ command: 'git commit' })] },
      'deny',
    ],
    [
      'nothing lifts the blacklist',
      denyBase,
      { user: [allow({ command: 'git commit' })], session: [allow({ tool: '*' })] },
      'deny',
    ],
    [
      'an allow never lowers a deny even with a broad match',
      denyBase,
      { user: [allow({ tool: '*' })] },
      'deny',
    ],
    [
      'an allow for something else does nothing',
      confirmBase,
      { user: [allow({ command: 'git push' })] },
      'confirm',
    ],
  ]
  it.each(table)('%s', (_name, base, patch, expected) => {
    expect(applyRules(base, git, layers(patch), opts).tier).toBe(expected)
  })

  it('does not lift a confirm that is not liftable', () => {
    const result = applyRules(
      { tier: 'confirm', liftable: false },
      git,
      layers({ user: [allow({ command: 'git commit' })] }),
      opts,
    )
    expect(result.tier).toBe('confirm')
  })

  it('lets a project allow lift when the user trusts the project', () => {
    const result = applyRules(
      confirmBase,
      git,
      layers({ project: [allow({ command: 'git commit' })] }),
      {
        env,
        trustProjectAllows: true,
      },
    )
    expect(result.tier).toBe('auto')
  })

  it('reports the rule note', () => {
    const result = applyRules(
      confirmBase,
      git,
      layers({ user: [block({ command: 'git commit' }, 'No commits today')] }),
      opts,
    )
    expect(result.reasons).toEqual(['No commits today'])
    const lifted = applyRules(
      confirmBase,
      git,
      layers({ user: [{ ...allow({ command: 'git commit' }), note: 'Fine' }] }),
      opts,
    )
    expect(lifted.reasons).toEqual(['Fine'])
  })
})

describe('parseRuleLayers', () => {
  it('accepts valid layers and fills in empty ones', () => {
    const parsed = parseRuleLayers({ user: [{ match: { command: 'ls' }, tier: 'auto' }] })
    expect(parsed.user).toHaveLength(1)
    expect(parsed.project).toEqual([])
    expect(parsed.session).toEqual([])
  })

  it.each([
    [{ user: [{ match: {}, tier: 'auto' }] }],
    [{ user: [{ match: { command: 'ls' }, tier: 'maybe' }] }],
    [{ user: [{ match: { command: 'ls', extra: 1 }, tier: 'auto' }] }],
    [{ nope: [] }],
    ['not an object'],
  ])('rejects %j', (input) => {
    expect(() => parseRuleLayers(input)).toThrow(/Invalid policy rules/)
  })
})

describe('applyRules: askedByRule', () => {
  const opts = { env }
  const base = { tier: 'auto', liftable: true } as const
  it('marks an ask that came from a rule', () => {
    const out = applyRules(base, git, { ...NO_RULES, user: [ask({ command: 'git commit' })] }, opts)
    expect(out.askedByRule).toBe(true)
  })
  it('does not mark a built-in ask or an allow', () => {
    expect(
      applyRules({ ...base, tier: 'confirm' }, git, NO_RULES, opts).askedByRule,
    ).toBeUndefined()
    const allowed = applyRules(
      { ...base, tier: 'confirm' },
      git,
      { ...NO_RULES, user: [allow({ command: 'git commit' })] },
      opts,
    )
    expect(allowed.askedByRule).toBeUndefined()
  })
})
