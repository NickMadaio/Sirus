import { describe, expect, it } from 'vitest'
import { DEFAULT_POLICY } from './default-policy.js'
import { extractFeatures, type FeatureInput } from './features.js'
import { PolicyOverridesSchema, PolicyTableSchema } from './policy-schema.js'
import { applyOverrides, decideByTable, resolvePolicy, ruleMatches } from './policy.js'

const decide = (input: FeatureInput) => decideByTable(extractFeatures(input))

describe('decideByTable', () => {
  it('sends research words to research on a standard model', () => {
    expect(decide({ text: 'research the best budget laptops for students' })).toMatchObject({
      skill: 'research',
      role: 'standard',
      confidence: 'high',
    })
  })

  it('sends code, fix, test and file mentions to code on a coder model', () => {
    for (const text of ['fix the failing build', 'open notes.txt', 'run the tests please']) {
      expect(decide({ text })).toMatchObject({ skill: 'code', role: 'coder' })
    }
  })

  it('sends an attached image to a vision model', () => {
    expect(decide({ text: 'what is this?', attachments: ['x.png'] })).toMatchObject({
      skill: 'chat',
      role: 'vision',
    })
  })

  it('sends short chit-chat to chat on a small model', () => {
    expect(decide({ text: 'hey, how is it going?' })).toMatchObject({
      skill: 'chat',
      role: 'small',
      confidence: 'high',
    })
  })

  it('is unsure when nothing matches, and falls back to chat', () => {
    const decision = decide({ text: 'Explain the idea of opportunity cost in simple words' })
    expect(decision).toMatchObject({ skill: 'chat', confidence: 'low', matched: [] })
  })

  it('is unsure when rules of the same priority disagree', () => {
    const decision = decide({ text: 'research the best test framework' })
    expect(decision.confidence).toBe('low')
    expect(decision.matched.slice(0, 2)).toEqual(['code-words', 'research-words'])
  })

  it('lets a higher priority win without a conflict', () => {
    expect(decide({ text: 'fix the bug at https://example.com/issue/1' })).toMatchObject({
      skill: 'code',
      confidence: 'high',
    })
  })

  it('uses a git repository to read a plain request as code', () => {
    const text = 'add a retry to the uploader'
    expect(decide({ text }).skill).toBe('chat')
    expect(decide({ text, gitRepo: true })).toMatchObject({ skill: 'code', role: 'coder' })
  })

  it('always follows an explicit skill', () => {
    expect(decide({ text: 'research the market', explicitSkill: 'code' })).toMatchObject({
      skill: 'code',
      role: 'coder',
      confidence: 'high',
    })
    expect(
      decide({ text: 'zzz long unrelated text here, nothing at all', explicitSkill: 'research' }),
    ).toMatchObject({ skill: 'research', role: 'standard' })
  })

  it('does not match a keyword inside a longer word', () => {
    expect(
      decide({ text: 'the contestant will attest to the latestness of this tale' }).matched,
    ).toEqual([])
  })
})

describe('ruleMatches', () => {
  const rule = PolicyTableSchema.parse({
    rules: [
      {
        id: 'r',
        when: { minLength: 10, maxLength: 20, attachments: ['pdf'] },
        skill: 'chat',
        role: 'small',
        reason: 'x',
      },
    ],
    fallback: { skill: 'chat', role: 'small', reason: 'x' },
  }).rules[0]

  it('needs every condition to hold', () => {
    const base = { text: 'twelve chars', attachments: ['a.pdf'] }
    expect(rule && ruleMatches(rule, extractFeatures(base))).toBe(true)
    expect(rule && ruleMatches(rule, extractFeatures({ ...base, text: 'short' }))).toBe(false)
    expect(rule && ruleMatches(rule, extractFeatures({ ...base, attachments: [] }))).toBe(false)
  })
})

describe('the policy schema', () => {
  it('ships a valid default table that names no model', () => {
    expect(PolicyTableSchema.safeParse(DEFAULT_POLICY).success).toBe(true)
    expect(JSON.stringify(DEFAULT_POLICY)).not.toMatch(/qwen|llama|gemma|mistral|gpt/i)
  })

  it('rejects a rule with no condition, a bad regex or an unknown role', () => {
    const bad = (rule: object) =>
      PolicyOverridesSchema.safeParse({
        rules: [{ id: 'x', skill: 'chat', role: 'small', reason: 'r', ...rule }],
      }).success
    expect(bad({ when: {} })).toBe(false)
    expect(bad({ when: { patterns: ['('] } })).toBe(false)
    expect(bad({ when: { keywords: ['a'] }, role: 'huge' })).toBe(false)
    expect(bad({ when: { keywords: ['a'] } })).toBe(true)
  })
})

describe('user overrides', () => {
  it('adds a rule that wins by priority, replaces one by id, and drops one by id', () => {
    const table = applyOverrides(
      DEFAULT_POLICY,
      PolicyOverridesSchema.parse({
        rules: [
          {
            id: 'mine',
            when: { keywords: ['invoice'] },
            skill: 'code',
            role: 'large',
            reason: 'mine',
            priority: 50,
          },
          { id: 'chit-chat', when: { maxLength: 5 }, skill: 'chat', role: 'small', reason: 'tiny' },
        ],
        disable: ['link'],
        skillRoles: { research: 'large' },
      }),
    )
    const run = (text: string) => decideByTable(extractFeatures({ text }), table)
    expect(run('research the invoice flow')).toMatchObject({ skill: 'code', role: 'large' })
    expect(run('see https://example.com now')).toMatchObject({ confidence: 'low', matched: [] })
    expect(table.rules.filter((rule) => rule.id === 'chit-chat')).toHaveLength(1)
    expect(
      decideByTable(extractFeatures({ text: 'x', explicitSkill: 'research' }), table).role,
    ).toBe('large')
  })

  it('reads settings data, keeps the defaults when there are none, and rejects bad data', () => {
    expect(resolvePolicy(undefined)).toBe(DEFAULT_POLICY)
    expect(resolvePolicy({ disable: ['vision'] }).rules.some((rule) => rule.id === 'vision')).toBe(
      false,
    )
    expect(() => resolvePolicy({ rules: [{ id: 'x' }] })).toThrow(/router policy/)
  })
})
