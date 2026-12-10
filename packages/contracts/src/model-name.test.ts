import { describe, expect, it } from 'vitest'
import { PullModelNameSchema } from './model-name.js'

describe('PullModelNameSchema', () => {
  it.each(['qwen3.5:2b', 'llama3.2:3b', 'phi4', 'mistral-nemo:12b', 'qwen3:4b-q4_K_M', 'a'])(
    'accepts %s',
    (name) => {
      expect(PullModelNameSchema.safeParse(name).success).toBe(true)
    },
  )

  it.each([
    '',
    'https://evil.example/model',
    'http://x:11434/a',
    '../etc/passwd',
    '/abs/path',
    'user/model:tag',
    'hf.co/user/model',
    'name:',
    ':tag',
    'name:tag:more',
    'Name',
    'a b',
    'name;rm -rf',
    'a'.repeat(101),
    '.hidden',
    'a..b',
  ])('rejects %s', (name) => {
    expect(PullModelNameSchema.safeParse(name).success).toBe(false)
  })

  it('says namespaced names are not supported yet', () => {
    const result = PullModelNameSchema.safeParse('user/model')
    expect(result.success ? '' : result.error.issues[0]?.message).toMatch(
      /user\/model.*hf\.co.*not supported yet/,
    )
  })
})
